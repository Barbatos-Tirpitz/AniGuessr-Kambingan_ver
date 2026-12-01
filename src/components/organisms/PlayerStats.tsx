import type { Achievements, Stats } from '../../data/player'

export function PlayerStats({ stats, achievements, streak, reset }: { stats: Stats; achievements: Achievements; streak: number; reset: () => void }) {
  return <section className="card" aria-label="Flight record">
    <p>Wins: {stats.wins} · Losses: {stats.losses} · Total points: {stats.points}</p>
    <p>Session streak: {streak}</p>
    <p>Achievements: First win {achievements.firstWin ? 'earned' : 'not earned'} · Three consecutive wins {achievements.threeWins ? 'earned' : 'not earned'}</p>
    <button type="button" onClick={reset}>Reset stats</button>
    <p>Stats reset does not remove settings, achievements or packs. Browser storage can be evicted.</p>
  </section>
}
