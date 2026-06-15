import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const { homeTeam, awayTeam, sport } = await request.json();

  const sportContext: Record<string, string> = {
    basketball: 'NBA basketball game (48 min, 4 quarters). Scores go up by 1, 2, or 3 each play. Final scores typically 95–125.',
    football: 'NFL football game (60 min, 4 quarters). Scores change by 3 (field goal), 6 (TD), 7 (TD+PAT), or 8 (TD+2pt). Final scores typically 17–38.',
    hockey: 'NHL hockey game (60 min, 3 periods). Scores go up by 1 each play. Final scores typically 2–6.',
    soccer: 'soccer match (90 min). Scores go up by 1 each play. Final scores typically 0–4.',
    baseball: 'MLB baseball game (9 innings). Scores go up by 1–4 runs each play. Final scores typically 2–10.',
  };

  const ctx = sportContext[sport] || sportContext.basketball;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const response = client.messages.stream({
          model: 'claude-opus-4-8',
          max_tokens: 4096,
          thinking: { type: 'enabled', budget_tokens: 1024 },
          messages: [
            {
              role: 'user',
              content: `Simulate a realistic ${ctx} between ${homeTeam} (home) and ${awayTeam} (away).

Output ONLY newline-delimited JSON objects, one per line, nothing else — no markdown, no commentary, no code blocks.

Each line must be exactly this JSON shape:
{"home":NUMBER,"away":NUMBER,"time":"STRING","play":"STRING"}

Rules:
- Start at {"home":0,"away":0,"time":"Start","play":"Tip-off"} (or appropriate sport opener)
- Generate 25–40 scoring events showing realistic momentum swings and lead changes
- Include a dramatic comeback attempt where the trailing team closes within a few points
- The "time" field should be realistic for the sport (e.g. "Q2 4:23", "2nd 14:31", "78'", "T3 7:22", "5th Inning")
- The "play" field is a short (≤12 words) description of the scoring play
- Final event must have time "Final"
- Home and away scores must never decrease
- Output nothing except the JSON lines`,
            },
          ],
        });

        let buffer = '';

        for await (const chunk of response) {
          if (
            chunk.type === 'content_block_delta' &&
            chunk.delta.type === 'text_delta'
          ) {
            buffer += chunk.delta.text;
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('{')) {
                try {
                  JSON.parse(trimmed); // validate before sending
                  controller.enqueue(encoder.encode(`data: ${trimmed}\n\n`));
                } catch {
                  // skip malformed lines
                }
              }
            }
          }
        }

        // flush remaining buffer
        const remaining = buffer.trim();
        if (remaining.startsWith('{')) {
          try {
            JSON.parse(remaining);
            controller.enqueue(encoder.encode(`data: ${remaining}\n\n`));
          } catch {
            // skip
          }
        }

        controller.enqueue(encoder.encode('data: {"type":"done"}\n\n'));
        controller.close();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Simulation failed';
        controller.enqueue(
          encoder.encode(`data: {"type":"error","message":${JSON.stringify(msg)}}\n\n`)
        );
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
