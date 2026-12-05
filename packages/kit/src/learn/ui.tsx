// The screens of kit learn: the guide, the academy (home, a section with its lessons and quiz, the Admin setup) and the
// investor deck. Server components with plain forms: no browser script is needed, so they work in every portal shell.
// Styles: @almash/kit/learn/learn.css (classes lr-*, colours from the portal's tokens with fallbacks). The forms post
// to server actions the business passes in (see docs/kit/guides-academy-deck.md for the few lines each page needs).
import type { ReactNode } from 'react';
import { scenesText } from './store.ts';
import { VisualView } from './visuals.tsx';
import { pct, type AcademyAdminData, type AcademyHome, type Deck, type DeckUpdate, type GuideRead, type Slide, type StudySection } from './types.ts';

type Action = (f: FormData) => void | Promise<void>;

export function LearnNotice({ error, saved }: { error?: string | null; saved?: boolean }) {
  if (error) return <p role="alert" className="lr-note lr-bad"><strong>Not done.</strong> {error}</p>;
  if (saved) return <p role="status" className="lr-note lr-good">Saved.</p>;
  return null;
}

// ------------------------------------------------------------------ guide
/** The guides a person reads, one portal at a time (?portal=...), with its contents and sections. */
export function GuideBook({ guides, portal, base }: { guides: GuideRead[]; portal?: string; base: string }) {
  if (!guides.length) return <div className="lr"><h1 className="lr-h1">Guide</h1><p className="lr-muted">The guide for your portal is being written. It shows here once it is ready.</p></div>;
  const g = guides.find((x) => x.portal === portal) ?? guides[0]!;
  return (
    <div className="lr">
      <h1 className="lr-h1">{g.title}</h1>
      {g.blurb ? <p className="lr-lead">{g.blurb}</p> : null}
      {guides.length > 1 ? (
        <nav className="lr-tabs" aria-label="Guides">
          {guides.map((x) => <a key={x.portal} href={`${base}?portal=${encodeURIComponent(x.portal)}`} aria-current={x.portal === g.portal ? 'page' : undefined}>{x.title}</a>)}
        </nav>
      ) : null}
      {g.sections.length ? (
        <>
          <nav className="lr-toc" aria-label="Contents"><h2 className="lr-h3">Contents</h2><ol>{g.sections.map((s) => <li key={s.slug}><a href={`#${s.slug}`}>{s.title}</a></li>)}</ol></nav>
          {g.sections.map((s) => (
            <section key={s.slug} id={s.slug} className="lr-card lr-guide">
              <h2 className="lr-h2">{s.title}</h2>
              {s.blurb ? <p className="lr-muted">{s.blurb}</p> : null}
              {/* the HTML is made by the kit's guide Markdown, which escapes everything the author typed */}
              <div className="gd" dangerouslySetInnerHTML={{ __html: s.html }} />
            </section>
          ))}
        </>
      ) : <p className="lr-muted">This guide has no sections yet.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ academy
const STATUS: Record<string, string> = { passed: 'Passed', open: 'Open', locked: 'Locked' };
function Status({ s }: { s: string }) { return <span className={`lr-badge lr-${s}`}>{STATUS[s] ?? s}</span>; }

export function AcademyHomeView({ home, base, setup }: { home: AcademyHome; base: string; setup?: string }) {
  const mine = home.paths.filter((p) => p.mine);
  const shown = mine.length ? mine : home.paths;
  return (
    <div className="lr">
      <h1 className="lr-h1">Academy</h1>
      <p className="lr-lead">Short lessons for your role, each section ending with a quiz. Pass a quiz with {pct(home.pass_bps)} or more to open the next section. You can retake a quiz as often as you like.</p>
      {home.gate && !home.admin ? <p className="lr-note">Finish your path to open the rest of the portal.</p> : null}
      {setup && home.admin ? <p><a className="lr-btn lr-ghost" href={setup}>Academy setup</a></p> : null}
      {shown.length === 0 ? <p className="lr-muted">There is no path for your role yet. Lessons show here once they are written.</p> : null}
      {shown.map((p) => {
        const done = p.sections.filter((s) => s.status === 'passed').length;
        return (
          <section key={p.code} className="lr-card">
            <h2 className="lr-h2">{p.title} <span className="lr-muted lr-small">{done} of {p.sections.length} passed</span></h2>
            {p.blurb ? <p className="lr-muted">{p.blurb}</p> : null}
            {p.sections.length === 0 ? <p className="lr-muted">This path has no sections yet.</p> : (
              <ol className="lr-list">
                {p.sections.map((s) => (
                  <li key={s.slug} className="lr-row">
                    <div>
                      {s.status === 'locked' ? <strong>{s.title}</strong> : <a href={`${base}/${s.slug}`}><strong>{s.title}</strong></a>}
                      <div className="lr-muted lr-small">{s.lessons} lessons, {s.questions} questions{s.best_bps != null ? `, best score ${pct(s.best_bps)}` : ''}</div>
                    </div>
                    <Status s={s.status} />
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function StudyView({ section, base, quiz, seen, error }: { section: StudySection; base: string; quiz: Action; seen: Action; error?: string | null }) {
  const last = section.last;
  return (
    <div className="lr">
      <p><a href={base}>Academy</a></p>
      <h1 className="lr-h1">{section.title} <Status s={section.status} /></h1>
      {section.blurb ? <p className="lr-lead">{section.blurb}</p> : null}
      <LearnNotice error={error} />
      {section.lessons.map((l, i) => (
        <section key={l.id} className="lr-card">
          <h2 className="lr-h2">Lesson {i + 1}: {l.title} {l.seen ? <span className="lr-badge lr-passed">Read</span> : null}</h2>
          <ol className="lr-scenes">
            {l.scenes.map((s, j) => (
              <li key={j} className="lr-scene">
                <p className="lr-caption">{s.caption}</p>
                {s.say && s.say !== s.caption ? <p className="lr-muted">{s.say}</p> : null}
                {s.points?.length ? <ul>{s.points.map((p, k) => <li key={k}>{p}</li>)}</ul> : null}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.image ? <img className="lr-img" src={s.image.src} alt={s.image.alt} loading="lazy" /> : null}
                {s.visual ? <VisualView v={s.visual} /> : null}
              </li>
            ))}
          </ol>
          {l.seen ? null : <form action={seen}><input type="hidden" name="lesson" value={l.id} /><input type="hidden" name="slug" value={section.slug} /><button className="lr-btn lr-ghost" type="submit">Mark as read</button></form>}
        </section>
      ))}
      <section className="lr-card" id="quiz">
        <h2 className="lr-h2">Quiz</h2>
        {last ? (
          <p className={`lr-note ${last.passed ? 'lr-good' : 'lr-bad'}`} role="status">
            Your last try: {last.correct} of {last.total} right ({pct(last.score_bps)}). {last.passed ? 'Passed.' : `The pass mark is ${pct(section.pass_bps)}: read the lessons again and retake the quiz.`}
          </p>
        ) : <p className="lr-muted">Answer every question. The pass mark is {pct(section.pass_bps)}.</p>}
        {section.questions.length === 0 ? <p className="lr-muted">This section has no quiz yet.</p> : (
          <form action={quiz}>
            <input type="hidden" name="slug" value={section.slug} />
            <input type="hidden" name="total" value={section.questions.length} />
            {section.questions.map((q, i) => {
              const r = last?.results?.[i];
              return (
                <fieldset key={q.id} className="lr-q">
                  <legend><strong>{i + 1}.</strong> {q.prompt}</legend>
                  {q.options.map((o, k) => (
                    <label key={k} className="lr-opt"><input type="radio" name={`q${i}`} value={k} required /> {o}</label>
                  ))}
                  {r ? <p className={`lr-small ${r.right ? 'lr-ok' : 'lr-no'}`}>{r.right ? 'Right last time.' : 'Wrong last time.'}{r.explain ? ` ${r.explain}` : ''}</p> : null}
                </fieldset>
              );
            })}
            <button className="lr-btn" type="submit">Send my answers</button>
          </form>
        )}
      </section>
    </div>
  );
}

export function AcademySetup({ data, action, error, saved, home }: { data: AcademyAdminData; action: Action; error?: string | null; saved?: boolean; home: string }) {
  return (
    <div className="lr">
      <p><a href={home}>Academy</a></p>
      <h1 className="lr-h1">Academy setup</h1>
      <p className="lr-lead">The lessons and quizzes come from the repository (docs/academy). An edit here is kept when new content arrives; the section then shows Edited here.</p>
      <LearnNotice error={error} saved={saved} />
      <section className="lr-card">
        <h2 className="lr-h2">Pass mark and gate</h2>
        <form action={action} className="lr-form">
          <input type="hidden" name="op" value="settings" />
          <label>Pass mark (%) <input name="pass_pct" type="number" min={50} max={100} step={1} defaultValue={Math.round(data.settings.pass_bps / 100)} required /></label>
          <label className="lr-check"><input type="checkbox" name="gate" defaultChecked={data.settings.gate} /> Gate: staff open only the academy and the guide until they pass their path</label>
          <button className="lr-btn" type="submit">Save settings</button>
        </form>
      </section>
      <section className="lr-card">
        <h2 className="lr-h2">Progress</h2>
        {data.progress.length === 0 ? <p className="lr-muted">No staff yet.</p> : (
          <table className="lr-table"><thead><tr><th>Name</th><th>Role</th><th>Passed</th><th>Attempts</th><th>Last try</th></tr></thead>
            <tbody>{data.progress.map((p) => <tr key={p.staff_id}><td>{p.name}</td><td>{p.role}</td><td>{p.passed} of {p.total}</td><td>{p.attempts}</td><td>{p.last_at ? p.last_at.slice(0, 10) : ''}</td></tr>)}</tbody></table>
        )}
      </section>
      <section className="lr-card">
        <h2 className="lr-h2">Paths</h2>
        {data.paths.length === 0 ? <p className="lr-muted">No path yet. Paths come from docs/academy/paths.json.</p> : (
          <ul className="lr-list">{data.paths.map((p) => <li key={p.code}><strong>{p.title}</strong> <span className="lr-muted lr-small">for {p.roles.join(', ')}: {p.sections.length ? p.sections.join(', ') : 'no sections yet'}</span></li>)}</ul>
        )}
      </section>
      {data.sections.map((s) => (
        <section key={s.slug} className="lr-card" id={`s-${s.slug}`}>
          <h2 className="lr-h2">{s.title} {s.edited ? <span className="lr-badge lr-open">Edited here</span> : null}</h2>
          <form action={action} className="lr-form">
            <input type="hidden" name="op" value="section" /><input type="hidden" name="slug" value={s.slug} />
            <label>Title <input name="title" defaultValue={s.title} required maxLength={100} /></label>
            <label>Blurb <input name="blurb" defaultValue={s.blurb} maxLength={400} /></label>
            <button className="lr-btn lr-ghost" type="submit">Save section</button>
          </form>
          {s.lessons.map((l) => (
            <details key={l.id} className="lr-edit"><summary>Lesson {l.sort + 1}: {l.title}</summary>
              <form action={action} className="lr-form">
                <input type="hidden" name="op" value="lesson" /><input type="hidden" name="id" value={l.id} />
                <label>Title <input name="title" defaultValue={l.title} required maxLength={100} /></label>
                <label>Scenes (one per block; first line the caption, &quot;- &quot; lines are points, &quot;Say:&quot; is read aloud)
                  <textarea name="scenes" rows={8} defaultValue={scenesText(l.scenes)} required /></label>
                <button className="lr-btn lr-ghost" type="submit">Save lesson</button>
              </form>
            </details>
          ))}
          {s.questions.map((q) => (
            <details key={q.id} className="lr-edit"><summary>Question {q.sort + 1}: {q.prompt}</summary>
              <QuestionForm action={action} op="question" id={q.id} q={q} />
              <form action={action}><input type="hidden" name="op" value="question_delete" /><input type="hidden" name="id" value={q.id} /><button className="lr-btn lr-danger" type="submit">Delete question</button></form>
            </details>
          ))}
          <details className="lr-edit"><summary>Add a question</summary><QuestionForm action={action} op="question_add" slug={s.slug} /></details>
        </section>
      ))}
    </div>
  );
}
function QuestionForm({ action, op, id, slug, q }: { action: Action; op: 'question' | 'question_add'; id?: string; slug?: string; q?: { prompt: string; options: string[]; answer: number; explain: string } }) {
  return (
    <form action={action} className="lr-form">
      <input type="hidden" name="op" value={op} />
      {id ? <input type="hidden" name="id" value={id} /> : null}
      {slug ? <input type="hidden" name="slug" value={slug} /> : null}
      <label>Question <input name="prompt" defaultValue={q?.prompt} required maxLength={400} /></label>
      <label>Options (one per line, 2 to 6) <textarea name="options" rows={4} defaultValue={q?.options.join('\n')} required /></label>
      <label>Right option (its number in the list) <input name="answer" type="number" min={1} max={6} defaultValue={q ? q.answer + 1 : 1} required /></label>
      <label>Why (shown after a try) <input name="explain" defaultValue={q?.explain} maxLength={600} /></label>
      <button className="lr-btn lr-ghost" type="submit">{op === 'question' ? 'Save question' : 'Add question'}</button>
    </form>
  );
}

// ------------------------------------------------------------------ investor deck
function SlideBody({ s, updates }: { s: Slide; updates: DeckUpdate[] }): ReactNode {
  switch (s.kind) {
    case 'title': return <>{s.subtitle ? <p className="lr-lead">{s.subtitle}</p> : null}</>;
    case 'points': return <ul className="lr-points">{s.points.map((p, i) => <li key={i}>{p}</li>)}</ul>;
    case 'text': return <p className="lr-lead">{s.body}</p>;
    case 'figures': return <dl className="lr-figs">{s.figures.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd><dd className="lr-small lr-muted">Source: {f.source}</dd></div>)}</dl>;
    case 'updates': return updates.length ? <ul className="lr-points">{updates.slice(0, s.count ?? 3).map((u) => <li key={u.id}><strong>{u.title}</strong>{u.date ? ` (${u.date})` : ''}: {u.summary}</li>)}</ul> : <p className="lr-muted">No release notes yet.</p>;
  }
}
export function DeckView({ deck, updates }: { deck: Deck; updates: DeckUpdate[] }) {
  return (
    <div className="lr">
      <h1 className="lr-h1">{deck.title}</h1>
      {deck.asOf ? <p className="lr-muted">As of {deck.asOf}</p> : null}
      <nav className="lr-tabs" aria-label="Slides">{deck.slides.map((s, i) => <a key={i} href={`#slide-${i + 1}`}>{i + 1}</a>)}<a href="#updates">Updates</a></nav>
      <div className="lr-deck">
        {deck.slides.map((s, i) => (
          <section key={i} id={`slide-${i + 1}`} className={`lr-slide lr-slide-${s.kind}`} aria-label={`Slide ${i + 1}`}>
            <p className="lr-small lr-muted">{deck.business} | {i + 1} of {deck.slides.length}</p>
            <h2 className="lr-slide-title">{s.title}</h2>
            <SlideBody s={s} updates={updates} />
            {s.note ? <p className="lr-small lr-muted lr-notes">Notes: {s.note}</p> : null}
          </section>
        ))}
      </div>
      <section id="updates" className="lr-card">
        <h2 className="lr-h2">Investor updates</h2>
        <p className="lr-muted lr-small">Written from the release notes in docs/releases, newest first.</p>
        {updates.length === 0 ? <p className="lr-muted">No release notes yet.</p> : updates.map((u) => (
          <article key={u.id} className="lr-update">
            <h3 className="lr-h3">{u.title}{u.date ? <span className="lr-muted lr-small"> {u.date}</span> : null}</h3>
            {u.summary ? <p>{u.summary}</p> : null}
            {u.points.length ? <ul>{u.points.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          </article>
        ))}
      </section>
    </div>
  );
}
