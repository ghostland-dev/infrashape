import { useState } from 'react';
import type { GalaxyState, StarView } from '../core/galaxy';

export function Galaxy({ galaxy, onOpen }: { galaxy: GalaxyState; onOpen?(path: string): void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const star = galaxy.stars.find((s) => s.id === picked) ?? galaxy.stars.find((s) => s.lit) ?? galaxy.stars[0];

  return (
    <div className="galaxy">
      <div className="orbit" role="list">
        {galaxy.stars.map((s) => (
          <button
            key={s.id}
            type="button"
            role="listitem"
            className={`star tone-${s.tone} ${star.id === s.id ? 'on' : ''}`}
            style={{ left: `${s.x}%`, top: `${s.y}%`, ['--star' as string]: s.color }}
            onClick={() => setPicked(s.id)}
            aria-pressed={star.id === s.id}
          >
            <i />
            <span>{s.tool}</span>
          </button>
        ))}
        <div className="orbit-core">
          <b>{galaxy.lit}</b>
          <span>of {galaxy.total}</span>
        </div>
      </div>
      <StarCard star={star} onOpen={onOpen} />
    </div>
  );
}

function StarCard({ star, onOpen }: { star: StarView; onOpen?(path: string): void }) {
  return (
    <article className="star-card">
      <p className="star-lane">{star.lane}</p>
      <h3>{star.tool}</h3>
      <p>{star.blurb}</p>
      <p className={`star-quest tone-${star.tone}`}>{star.quest}</p>
      <p className="muted">
        {star.id === 'vault' ? 'Watches every file in this environment' : star.lit ? `${star.files} file${star.files === 1 ? '' : 's'} in this environment` : 'This star is still dark'}
      </p>
      {star.path && onOpen && (
        <button className="btn primary" type="button" onClick={() => onOpen(star.path!)}>Open {star.path}</button>
      )}
    </article>
  );
}
