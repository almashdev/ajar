import Link from 'next/link';
import type { Boot } from '@/server/site';
import { t } from '@/server/site';

// The home hero: a real doorway. The leaf swings open once on arrival (a CSS 3D turn, transform only) onto a cupboard
// of things people lend, under a fanlight with the root of the name. Everything has a fixed size, so nothing moves
// around it, and with reduced motion the door simply stands open.
const PLANS: Array<[string, string]> = [['A Saturday project', 'tools'], ['A long weekend', 'outdoor-camping'], ['Movie night', 'cameras-electronics'], ['A backyard party', 'party-events']];

export function Hero({ b }: { b: Boot }) {
  const plans = PLANS.filter(([, id]) => b.categories.some((c) => c.id === id));
  return (
    <section className="hero"><div className="wrap hero-grid">
      <div className="hero-copy">
        <h1>{t(b, 'home.h1', 'Rent anything from people nearby')}</h1>
        <p className="lead">{t(b, 'home.lead', 'A drill for Saturday, a tent for the long weekend, a projector for movie night. Borrow it from a neighbour for a fair price, then hand it back.')}</p>
        <form className="searchbar" action="/rent" method="get" role="search" aria-label="Search rentals">
          <input type="search" name="q" placeholder="What do you need?" aria-label="What do you need?" />
          <select name="place" aria-label="Pickup area" defaultValue=""><option value="">Anywhere in the GTA</option>{b.places.filter((p) => p.gta).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className="btn btn--primary">Search rentals</button>
        </form>
        {plans.length ? <ul className="plans" aria-label="Start from a plan">{plans.map(([name, id]) => <li key={id}><Link href={`/rent/${id}`}>{name}</Link></li>)}</ul> : null}
        <p className="small hero-own">Own things that sit unused? <Link href="/list-your-items">List your items and earn</Link></p>
      </div>
      <DoorScene />
    </div></section>
  );
}

function DoorScene() {
  return (
    <div className="scene" role="img" aria-label="An open door onto shelves of things to rent: a camera, a mixer, a drill, books, a tent and a guitar">
      <svg className="scene-art" viewBox="0 0 440 440" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path className="scene-spill" d="M92 408h196l96 32H24z" fill="var(--amber-hi)" opacity=".38" />
        {/* the wall opening: a fanlight over a doorway */}
        <path d="M76 408V136a114 114 0 0 1 228 0v272z" fill="var(--ink)" />
        <path d="M92 132a98 98 0 0 1 196 0z" fill="var(--ink-2)" />
        <g stroke="var(--amber)" strokeWidth="2.4"><path d="M190 132V38M190 132L96 104M190 132l94-28M190 132L124 60M190 132l66-72" /><path d="M138 132a52 52 0 0 1 104 0" fill="var(--ink)" /><path d="M114 132a76 76 0 0 1 152 0" /></g>
        <text x="190" y="124" textAnchor="middle" fill="var(--amber-hi)" fontSize="27" fontWeight="700" fontFamily="'Geeza Pro','Noto Naskh Arabic','Segoe UI',Tahoma,serif" direction="rtl">إيجار</text>
        <path d="M92 146h196v262H92z" fill="#F7D9A0" /><path d="M92 146h196v262H92z" fill="var(--amber-soft)" opacity=".55" />
        {/* two shelves */}
        <g stroke="var(--ink)" strokeWidth="5"><path d="M94 226h192M94 304h192" /></g>
        <g stroke="var(--ink)" strokeWidth="3">
          {/* camera and stand mixer */}
          <path d="M118 184l4-8h16l4 8h8a5 5 0 0 1 5 5v29a5 5 0 0 1-5 5h-40a5 5 0 0 1-5-5v-29a5 5 0 0 1 5-5z" fill="var(--card)" /><circle cx="130" cy="203" r="10" fill="var(--jade)" />
          <path d="M204 222h50M208 222v-52h40a8 8 0 0 1 0 16h-28v36" fill="var(--clay-soft)" /><path d="M224 200h34c0 14-6 20-12 20h-10c-6 0-12-6-12-20z" fill="var(--clay)" />
          {/* drill and books */}
          <path d="M108 254h38a6 6 0 0 1 6 6v6a6 6 0 0 1-6 6h-38z" fill="var(--amber)" /><path d="M152 263h14M116 272l5 28h18l-5-28" fill="var(--card)" />
          <path d="M210 256h12v45h-12z" fill="var(--jade)" /><path d="M222 250h14v51h-14z" fill="var(--card)" /><path d="M238 259l12-4 13 43-12 3z" fill="var(--sky)" />
          {/* tent and guitar */}
          <path d="M144 334l-42 70h84z" fill="var(--jade)" /><path d="M144 362l-20 42h40z" fill="var(--amber-soft)" />
          <path d="M240 402c-13 0-19-8-17-17 1-6 6-8 6-13s-3-9 1-14c4-4 16-4 20 0s1 9 1 14 5 7 6 13c2 9-4 17-17 17z" fill="var(--clay)" /><circle cx="240" cy="379" r="5" fill="var(--ink)" /><path d="M240 372v-56M235 316h10" strokeWidth="5" />
        </g>
        <path d="M68 408h244" stroke="var(--ink)" strokeWidth="6" />
      </svg>
      <span className="scene-door" aria-hidden="true"><span className="scene-leaf"><i /><i /><b /></span></span>
    </div>
  );
}
