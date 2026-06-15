'use client';

import { useRef, useState, useCallback, useEffect } from 'react';

type SoundType = 'beep' | 'chime' | 'siren';
type Sport = 'basketball' | 'football' | 'hockey' | 'soccer' | 'baseball';

interface PlayEvent {
  home: number;
  away: number;
  time: string;
  play: string;
}

function playSound(type: SoundType) {
  const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();

  const schedule = (freq: number, start: number, dur: number, wave: OscillatorType = 'sine') => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.4, ctx.currentTime + start);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + dur + 0.05);
  };

  if (type === 'beep') {
    schedule(880, 0, 0.15);
    schedule(880, 0.2, 0.15);
    schedule(880, 0.4, 0.3);
  } else if (type === 'chime') {
    [523, 659, 784, 1047].forEach((f, i) => schedule(f, i * 0.18, 0.4));
  } else {
    for (let i = 0; i < 6; i++) {
      schedule(i % 2 === 0 ? 660 : 440, i * 0.18, 0.2, 'sawtooth');
    }
  }
}

const SPORT_EMOJI: Record<Sport, string> = {
  basketball: '🏀',
  football: '🏈',
  hockey: '🏒',
  soccer: '⚽',
  baseball: '⚾',
};

export default function Home() {
  const [homeTeam, setHomeTeam] = useState('Lakers');
  const [awayTeam, setAwayTeam] = useState('Celtics');
  const [sport, setSport] = useState<Sport>('basketball');
  const [homeScore, setHomeScore] = useState(0);
  const [awayScore, setAwayScore] = useState(0);
  const [threshold, setThreshold] = useState(10);
  const [sound, setSound] = useState<SoundType>('chime');
  const [alarmOn, setAlarmOn] = useState(false);
  const [alarmFired, setAlarmFired] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [gameTime, setGameTime] = useState('');
  const [log, setLog] = useState<PlayEvent[]>([]);
  const [simDone, setSimDone] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const alarmFiredRef = useRef(false);

  const spread = Math.abs(homeScore - awayScore);

  const checkAlarm = useCallback(
    (home: number, away: number) => {
      if (!alarmOn || alarmFiredRef.current) return;
      if (Math.abs(home - away) <= threshold) {
        alarmFiredRef.current = true;
        setAlarmFired(true);
        playSound(sound);
      }
    },
    [alarmOn, threshold, sound]
  );

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [log]);

  function adjustScore(team: 'home' | 'away', delta: number) {
    if (simulating) return;
    setHomeScore((h) => {
      const newH = team === 'home' ? Math.max(0, h + delta) : h;
      setAwayScore((a) => {
        const newA = team === 'away' ? Math.max(0, a + delta) : a;
        checkAlarm(newH, newA);
        return newA;
      });
      return newH;
    });
  }

  function reset() {
    setHomeScore(0);
    setAwayScore(0);
    setAlarmOn(false);
    setAlarmFired(false);
    alarmFiredRef.current = false;
    setSimulating(false);
    setSimDone(false);
    setGameTime('');
    setLog([]);
  }

  async function startSimulation() {
    if (simulating) return;
    reset();
    await new Promise((r) => setTimeout(r, 50)); // let state flush
    setSimulating(true);

    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ homeTeam, awayTeam, sport }),
      });

      if (!res.ok || !res.body) throw new Error('API error');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let partial = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        partial += decoder.decode(value, { stream: true });
        const parts = partial.split('\n\n');
        partial = parts.pop() ?? '';

        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim();
          if (!line) continue;

          try {
            const evt = JSON.parse(line);

            if (evt.type === 'done') {
              setSimulating(false);
              setSimDone(true);
              return;
            }
            if (evt.type === 'error') {
              throw new Error(evt.message);
            }

            const { home, away, time, play } = evt as PlayEvent;
            setHomeScore(home);
            setAwayScore(away);
            setGameTime(time);
            setLog((prev) => [...prev, { home, away, time, play }]);

            // check alarm with current alarmOn from ref
            if (alarmOn && !alarmFiredRef.current && Math.abs(home - away) <= threshold) {
              alarmFiredRef.current = true;
              setAlarmFired(true);
              playSound(sound);
            }

            // pace: ~300ms between events so it feels live
            await new Promise((r) => setTimeout(r, 300));
          } catch (e) {
            if ((e as Error).message !== 'Unexpected end of JSON input') {
              console.error('Parse error:', e);
            }
          }
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSimulating(false);
    }
  }

  const spreadColor =
    alarmFired
      ? 'text-red-400'
      : spread <= threshold
      ? 'text-green-400'
      : 'text-gray-400';

  const progressPct = Math.min(100, (threshold > 0 ? (1 - spread / threshold) * 100 : 0));

  return (
    <main className="min-h-screen bg-gray-950 flex flex-col items-center px-4 py-10 gap-8">
      {/* Header */}
      <div className="text-center">
        <h1 className="text-5xl font-black tracking-tight text-white">
          Come<span className="text-green-400">back</span>
        </h1>
        <p className="text-gray-500 text-sm mt-1">Never sleep through a comeback again</p>
      </div>

      {/* Alarm fired banner */}
      {alarmFired && (
        <div className="w-full max-w-lg bg-red-500 rounded-xl px-5 py-3 flex items-center gap-3 animate-pulse">
          <span className="text-2xl">🚨</span>
          <div>
            <p className="font-bold text-white">Comeback Alert!</p>
            <p className="text-red-100 text-sm">
              The spread is within {threshold} — it&apos;s game on!
            </p>
          </div>
        </div>
      )}

      {/* Setup card */}
      <div className="w-full max-w-lg bg-gray-900 rounded-2xl p-5 flex flex-col gap-4">
        {/* Sport */}
        <div className="flex gap-2 justify-center">
          {(Object.keys(SPORT_EMOJI) as Sport[]).map((s) => (
            <button
              key={s}
              onClick={() => setSport(s)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                sport === s
                  ? 'bg-green-500 text-black'
                  : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
              }`}
            >
              {SPORT_EMOJI[s]} {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>

        {/* Teams */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-500 uppercase tracking-wider">Home</label>
            <input
              className="w-full mt-1 bg-gray-800 rounded-lg px-3 py-2 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-green-500"
              value={homeTeam}
              onChange={(e) => setHomeTeam(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs text-gray-500 uppercase tracking-wider">Away</label>
            <input
              className="w-full mt-1 bg-gray-800 rounded-lg px-3 py-2 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-green-500"
              value={awayTeam}
              onChange={(e) => setAwayTeam(e.target.value)}
            />
          </div>
        </div>

        {/* Alarm settings */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-gray-500 uppercase tracking-wider">Alarm within</label>
            <div className="flex items-center gap-2 mt-1">
              <input
                type="number"
                min={1}
                max={99}
                className="w-20 bg-gray-800 rounded-lg px-3 py-2 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-green-500"
                value={threshold}
                onChange={(e) => setThreshold(Math.max(1, parseInt(e.target.value) || 1))}
              />
              <span className="text-gray-500 text-sm">points</span>
            </div>
          </div>
          <div>
            <label className="text-xs text-gray-500 uppercase tracking-wider">Sound</label>
            <select
              className="w-full mt-1 bg-gray-800 rounded-lg px-3 py-2 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-green-500"
              value={sound}
              onChange={(e) => setSound(e.target.value as SoundType)}
            >
              <option value="beep">Beep</option>
              <option value="chime">Chime</option>
              <option value="siren">Siren</option>
            </select>
          </div>
        </div>
      </div>

      {/* Scoreboard */}
      <div className="w-full max-w-lg bg-gray-900 rounded-2xl p-6">
        <div className="grid grid-cols-3 items-center gap-4">
          {/* Home */}
          <div className="flex flex-col items-center gap-2">
            <span className="text-xs text-gray-500 uppercase tracking-wider font-medium">
              {homeTeam}
            </span>
            <span className="text-7xl font-black tabular-nums">{homeScore}</span>
            <div className="flex gap-2">
              <button
                onClick={() => adjustScore('home', -1)}
                disabled={simulating}
                className="w-8 h-8 rounded-full bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-lg font-bold leading-none transition-colors"
              >
                −
              </button>
              <button
                onClick={() => adjustScore('home', 1)}
                disabled={simulating}
                className="w-8 h-8 rounded-full bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-lg font-bold leading-none transition-colors"
              >
                +
              </button>
            </div>
          </div>

          {/* Spread */}
          <div className="flex flex-col items-center gap-1">
            <span className={`text-4xl font-black tabular-nums ${spreadColor}`}>{spread}</span>
            <span className="text-xs text-gray-600">spread</span>
            {gameTime && (
              <span className="text-xs text-gray-500 mt-1 bg-gray-800 px-2 py-0.5 rounded-full">
                {gameTime}
              </span>
            )}
            {/* Progress bar */}
            <div className="w-full mt-2 h-1.5 bg-gray-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  spread <= threshold ? 'bg-green-400' : 'bg-gray-600'
                }`}
                style={{ width: `${Math.max(0, progressPct)}%` }}
              />
            </div>
          </div>

          {/* Away */}
          <div className="flex flex-col items-center gap-2">
            <span className="text-xs text-gray-500 uppercase tracking-wider font-medium">
              {awayTeam}
            </span>
            <span className="text-7xl font-black tabular-nums">{awayScore}</span>
            <div className="flex gap-2">
              <button
                onClick={() => adjustScore('away', -1)}
                disabled={simulating}
                className="w-8 h-8 rounded-full bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-lg font-bold leading-none transition-colors"
              >
                −
              </button>
              <button
                onClick={() => adjustScore('away', 1)}
                disabled={simulating}
                className="w-8 h-8 rounded-full bg-gray-800 hover:bg-gray-700 disabled:opacity-30 text-lg font-bold leading-none transition-colors"
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="w-full max-w-lg flex gap-3">
        <button
          onClick={() => {
            if (!alarmOn) {
              setAlarmFired(false);
              alarmFiredRef.current = false;
            }
            setAlarmOn((v) => !v);
          }}
          className={`flex-1 py-3 rounded-xl font-bold text-sm transition-all ${
            alarmOn
              ? 'bg-green-500 text-black hover:bg-green-400'
              : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
          }`}
        >
          {alarmOn ? '🔔 Alarm On' : '🔕 Set Alarm'}
        </button>

        <button
          onClick={() => playSound(sound)}
          className="px-4 py-3 rounded-xl bg-gray-800 text-gray-400 hover:bg-gray-700 text-sm font-medium transition-all"
          title="Preview sound"
        >
          ▶ Test
        </button>

        <button
          onClick={reset}
          className="px-4 py-3 rounded-xl bg-gray-800 text-gray-400 hover:bg-gray-700 text-sm font-medium transition-all"
        >
          Reset
        </button>
      </div>

      {/* Simulate button */}
      <div className="w-full max-w-lg">
        <button
          onClick={startSimulation}
          disabled={simulating}
          className="w-full py-4 rounded-xl font-bold text-base transition-all bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-white shadow-lg"
        >
          {simulating ? (
            <span className="flex items-center justify-center gap-2">
              <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              Simulating game…
            </span>
          ) : simDone ? (
            '🏁 Simulate Again'
          ) : (
            `${SPORT_EMOJI[sport]} Simulate Game with AI`
          )}
        </button>
        <p className="text-xs text-gray-600 text-center mt-2">
          Claude AI will simulate a live game play-by-play
        </p>
      </div>

      {/* Play-by-play log */}
      {log.length > 0 && (
        <div className="w-full max-w-lg bg-gray-900 rounded-2xl p-4">
          <h2 className="text-xs text-gray-500 uppercase tracking-wider font-medium mb-3">
            Play-by-play
          </h2>
          <div
            ref={logRef}
            className="flex flex-col gap-1.5 max-h-64 overflow-y-auto pr-1 scroll-smooth"
          >
            {log.map((evt, i) => (
              <div
                key={i}
                className={`flex items-center gap-3 text-sm rounded-lg px-3 py-1.5 transition-colors ${
                  alarmFired && i === log.length - 1 && Math.abs(evt.home - evt.away) <= threshold
                    ? 'bg-red-900/40 text-red-200'
                    : 'bg-gray-800/50 text-gray-300'
                }`}
              >
                <span className="text-gray-600 text-xs w-20 shrink-0">{evt.time}</span>
                <span className="flex-1">{evt.play}</span>
                <span className="text-gray-500 text-xs tabular-nums shrink-0 font-mono">
                  {evt.home}–{evt.away}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
