'use client';
import { createContext, useContext, type ReactNode } from 'react';

// Which door the shared working screens go through. A business wires its own server actions once (each one calls
// the kit's server `door()` with the signed-in staff member) and wraps its portal in <DoorProvider>. The same screens
// (Act, SaveForm, tables) then run for an Admin and for every staff role; the database decides what each may do, and
// the screens hide what a role cannot use.
export type ActionResult = { ok: true; data: unknown } | { ok: false; message: string; fieldErrors?: Record<string, string> };
export interface DoorActions {
  /** Which door: 'admin' or a staff role name; only used to pick the portal base path. */
  kind: string;
  /** Run one named database action (`ops_do` / `admin_do` / `staff_do`). */
  act(action: string, payload: Record<string, unknown>, refresh?: string[]): Promise<ActionResult>;
  /** Run an action every role shares (the door's ops_do); defaults to act. */
  ops?(action: string, payload: Record<string, unknown>, refresh?: string[]): Promise<ActionResult>;
  /** Save one row through the allow-listed save. */
  save(table: string, values: Record<string, unknown>, rowKey: string | null, extra?: Record<string, unknown>): Promise<ActionResult>;
  /** Portal base path: '/admin' or '/staff'. */
  base: string;
}
const missing = async (): Promise<ActionResult> => ({ ok: false, message: 'This screen is not connected to the server yet.' });
const Ctx = createContext<DoorActions>({ kind: 'admin', act: missing, save: missing, base: '/admin' });

export function DoorProvider({ actions, children }: { actions: DoorActions; children: ReactNode }) {
  return <Ctx.Provider value={actions}>{children}</Ctx.Provider>;
}
export function useDoor(): DoorActions {
  return useContext(Ctx);
}
