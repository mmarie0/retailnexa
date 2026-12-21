'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { UpcSibling } from '@/lib/wholesale/item-photo';

const UpcIndexContext = createContext<UpcSibling[]>([]);

/** Products on the inventory page, used to warn when a UPC is already taken. */
export function UpcIndex({ items, children }: { items: UpcSibling[]; children: ReactNode }) {
  return <UpcIndexContext.Provider value={items}>{children}</UpcIndexContext.Provider>;
}

export function useUpcIndex() {
  return useContext(UpcIndexContext);
}
