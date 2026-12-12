import type { PlayState } from '../core/play';

export function Rank({ play }: { play: PlayState }) {
  const width = Math.max(0, Math.min(100, play.health));
  return (
    <section className="rank" aria-label="Project rank">
      <div className="rank-score">
        <b>Lv {play.level}</b>
        <span>{play.title}</span>
        <div className="rank-meter" title={`${play.health} / 100`}>
          <i style={{ width: `${width}%` }} />
        </div>
        <span>{play.health}</span>
      </div>
      <p className="rank-quest">{play.quest}</p>
      <div className="rank-badges">
        {play.badges.map((b) => (
          <span key={b.id} className={b.earned ? 'badge on' : 'badge'} title={b.detail}>{b.name}</span>
        ))}
      </div>
    </section>
  );
}

export function AuthorNotice() {
  return (
    <footer className="legal">
      Ismail Mouyahada, software engineer and DevSecOps. All rights reserved. Cloning or selling InfraShape without written permission is prohibited.
    </footer>
  );
}
