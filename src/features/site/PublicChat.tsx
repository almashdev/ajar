'use client';
import { usePathname } from 'next/navigation';
import { ChatWidget } from '@almash/kit/src/chat/Widget.tsx';
import { chatLines } from './chat-lines';

/** The live chat of the public pages: it knows the page it is on, and says a line about it. */
export function PublicChat() {
  return <ChatWidget brand="Ajar" endpoint="/api/chat" storageKey="ajar_chat" placeholder="Write a message" page={usePathname() ?? '/'} nudges={chatLines} />;
}
