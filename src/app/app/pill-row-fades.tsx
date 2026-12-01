'use client';
import { useEffect } from 'react';
import { hasMoreAtEnd, hasMoreAtStart } from './page-tabs';

/**
 * Edge fades for every row that scrolls sideways: the page tabs under the header and each `.pill-row`
 * (Accounting, Profit, Bank, Bill status and period chips). The pill rows are rendered on the server, so
 * one watcher here marks them all: `data-more-end` while a pill is
 * hidden past the end, `data-more-start` once scrolled. globals.css draws the fades on the right edges
 * in both directions. Only while something is actually hidden, so a fully visible last tab is never cut
 * (#235 QA Low). It also brings the current pill into view, so Trial balance isn't off-screen at
 * 390px (QA S3 on d1e6d9e).
 */
export const EDGE_FADE_ROWS = '.pill-row, [data-page-tabs]';

export function PillRowFades() {
  useEffect(() => {
    const tracked = new Set<HTMLElement>();
    const update = (el: HTMLElement) => {
      const cs = getComputedStyle(el);
      el.toggleAttribute('data-more-start', hasMoreAtStart({ scrollLeft: el.scrollLeft, padStart: parseFloat(cs.paddingInlineStart) || 0 }));
      el.toggleAttribute('data-more-end', hasMoreAtEnd({
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollLeft: el.scrollLeft,
        padEnd: parseFloat(cs.paddingInlineEnd) || 0,
      }));
    };
    const onScroll = (e: Event) => update(e.currentTarget as HTMLElement);
    const ro = new ResizeObserver((entries) => { for (const e of entries) update(e.target as HTMLElement); });
    const scan = () => {
      const now = new Set(document.querySelectorAll<HTMLElement>(EDGE_FADE_ROWS));
      for (const el of tracked) {
        if (now.has(el)) continue;
        el.removeEventListener('scroll', onScroll);
        ro.unobserve(el);
        tracked.delete(el);
      }
      for (const el of now) {
        if (tracked.has(el)) { update(el); continue; }
        tracked.add(el);
        el.addEventListener('scroll', onScroll, { passive: true });
        ro.observe(el);
        const cur = el.querySelector<HTMLElement>('[aria-current="page"]');
        if (cur && el.scrollWidth > el.clientWidth) cur.scrollIntoView({ inline: 'nearest', block: 'nearest' });
        update(el);
      }
    };
    scan();
    // Pages swap their rows on navigation; rescan once per frame when the page changes.
    let frame = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(scan); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      cancelAnimationFrame(frame);
      ro.disconnect();
      for (const el of tracked) el.removeEventListener('scroll', onScroll);
    };
  }, []);
  return null;
}
