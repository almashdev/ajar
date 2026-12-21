import Link from 'next/link';
import { asStaff } from '@/server/staff';
import { Do, Table } from '@/features/staff/ui';

const GAME_WORDS: Record<string, string> = { wheel: 'Prize wheel', doors: 'Pick a door', scratch: 'Scratch card', blackjack: 'Beat the dealer', cups: 'Cups and ball', plinko: 'Disc drop', pack: 'Card pack', coin: 'Coin flip', dice: 'Dice roll', slots: 'Three reels', drop: 'Capsule machine', mystery: 'Mystery boxes', jar: 'Cookie jar' };
interface G { kinds: Record<string, number>; prizes: Array<{ id: string; label: string; kind: string; weight: number; active: boolean }>; plays_7d: number; claims_7d: number }
export default async function Game() {
  const g = await asStaff<G>('admin_read', 'prizes');
  const total = g.prizes.filter((p) => p.active).reduce((n, p) => n + p.weight, 0) || 1;
  return (
    <>
      <h1>Prize game</h1>
      <p className="muted">Plays in 7 days: {g.plays_7d}. Codes claimed: {g.claims_7d}. Each claim is a lead. When it shows is in <Link href="/admin/settings">Settings</Link>.</p>
      <Table head={['Prize', 'Chance', 'Change']} rows={g.prizes.map((p) => [p.label, p.active ? `${Math.round((p.weight / total) * 100)}%` : 'Off',
        <Do key="d" name="prize_set" values={{ id: p.id }} label="Save" done="Saved."><div className="grid2"><label className="field"><span>Weight</span><input type="number" inputMode="numeric" name="weight" min="0" defaultValue={p.weight} required /></label>
          <label className="field"><span>In the game</span><select name="active" defaultValue={String(p.active)}><option value="true">Yes</option><option value="false">No</option></select></label></div></Do>])} />
      <h2>Games</h2>
      <p className="muted">Twelve games take turns: every game once before one repeats. A weight of 0 turns a game off; a higher weight brings it more often.</p>
      <Table head={['Game', 'Weight', 'Change']} rows={Object.keys(GAME_WORDS).map((k) => [GAME_WORDS[k], g.kinds[k] ?? 0,
        <Do key="d" name="game_kind_set" values={{ kind: k }} label="Save" done="Saved."><label className="field"><span>Weight for {GAME_WORDS[k]}</span><input type="number" inputMode="numeric" name="weight" min="0" max="100" defaultValue={g.kinds[k] ?? 0} required /></label></Do>])} />
    </>
  );
}
