'use client';
import { useEffect } from 'react';
import { claimSeen } from '@/server/actions/sourcing';

/** Tells the server once that a person's browser opened the claim page. */
export function ClaimSeen({ token }: { token: string }) {
  useEffect(() => { void claimSeen(token).catch(() => null); }, [token]);
  return null;
}
