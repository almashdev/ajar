'use client';
import { Files } from '@/features/uploads/parts';

// Adds a stock photo to a catalog item (Admin and Marketing).
export function StockPhoto({ item }: { item: string }) {
  return <Files queue="staff" group={`catalog:${item}`} sender="catalog" args={{ item }} label="Add a stock photo" max={1} chooseLabel="Choose a photo" />;
}
