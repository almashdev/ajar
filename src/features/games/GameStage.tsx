'use client';
import { GameStage as KitStage, type GameStageProps } from '@almash/kit/games/GameStage';
import type { GameThemeValue } from '@almash/kit/games/theme';
import './games.css';

// The prize games live in the kit (REQ-078); Ajar sets only its look and words here.
const THEME: GameThemeValue = {
  p: 'ajg', primary: 'btn btn--primary amber', ghost: 'btn btn--ghost ghost', mark: 'aj',
  pack: { brand: <img src="/brand/ajar-mark.svg" width={64} height={64} alt="" />, sub: 'Prize pack', art: ['Weekend project', 'Camping trip', 'Backyard party', 'Moving day', 'Studio day', 'Garden day', 'Game night', 'Beach day'] },
  wheel: { slices: ['#12322B', '#E8A33D', '#FBF6EC'], text: ['#FBF6EC', '#12322B', '#12322B'], ring: '#12322B', hub: '#FBF6EC' },
  plinko: { board: '#12322B', slot: '#1E4A40', mid: '#B36F00', hitText: '#8A5A0B', disc: '#E8A33D' },
  words: { prize: 'prize', off: 'off the service fee' }
};
const COLOURS = ['#E8A33D', '#12322B', '#FBEBCB', '#FFFFFF', '#1E4A40'];
export default function GameStage(p: Omit<GameStageProps, 'theme' | 'colours'>) { return <KitStage {...p} theme={THEME} colours={COLOURS} />; }
