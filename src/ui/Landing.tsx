import hero from '../assets/hero.jpg';
import galaxyImg from '../assets/galaxy.jpg';
import mark from '../assets/mark.jpg';
import type { GalaxyState } from '../core/galaxy';
import type { PlayState } from '../core/play';
import { Galaxy } from './Galaxy';
import { AuthorNotice } from './Rank';

export function Landing({ play, galaxy, onEnter }: { play: PlayState; galaxy: GalaxyState; onEnter(): void }) {
  return (
    <div className="landing">
      <header className="land-bar">
        <div className="brand"><img src={mark} alt="" width={28} height={28} />InfraShape</div>
        <button className="btn primary" type="button" onClick={onEnter}>Enter the studio</button>
      </header>

      <section className="hero" style={{ backgroundImage: `url(${hero})` }}>
        <div className="hero-copy">
          <p className="kicker">DevSecOps studio</p>
          <h1>See the shape of your infrastructure.</h1>
          <p>Diagrams, a living rank, and a galaxy of the tools you actually use. Parsing stays in the browser. Open a folder and the stars light up.</p>
          <div className="hero-actions">
            <button className="btn primary" type="button" onClick={onEnter}>Enter the studio</button>
            <a className="btn" href="#galaxy">Explore the galaxy</a>
          </div>
          <dl className="hero-stats">
            <div><dt>Level</dt><dd>{play.level}</dd></div>
            <div><dt>{play.title}</dt><dd>{play.health}</dd></div>
            <div><dt>Stars</dt><dd>{galaxy.lit}/{galaxy.total}</dd></div>
          </dl>
        </div>
      </section>

      <section className="land-points">
        <article>
          <h2>Diagrams that follow the file</h2>
          <p>Docker, Kubernetes, Helm, Terraform, Ansible, CI, Jenkins, Argo CD, and SQL. The picture updates as you type.</p>
        </article>
        <article>
          <h2>A rank you can raise</h2>
          <p>Each environment has health, a title, and badges. Fix the errors and the rank moves. The quest names the next step.</p>
        </article>
        <article>
          <h2>Your own projects</h2>
          <p>Open a folder from your machine. Nothing is uploaded. Workspaces keep dev, stage, and prod apart.</p>
        </article>
      </section>

      <section id="galaxy" className="galaxy-wrap" style={{ backgroundImage: `url(${galaxyImg})` }}>
        <div className="galaxy-head">
          <p className="kicker">DevSecOps galaxy</p>
          <h2>Twelve tools. One map.</h2>
          <p>{galaxy.quest}</p>
        </div>
        <Galaxy galaxy={galaxy} />
      </section>

      <AuthorNotice />
    </div>
  );
}
