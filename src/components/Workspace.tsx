"use client";
import { WorkspaceTools } from "./WorkspaceTools";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { FadeIn, SlideTabs } from "./motion/MotionPrimitives";

export function Workspace<K extends string>({
  label,
  name,
  tabs,
  active,
  onChange,
  action,
  tools,
  children,
}: {
  label: string;
  name: string;
  tabs: { id: K; label: string; icon: LucideIcon; badge?: number; liveDot?: boolean }[];
  active: K;
  onChange: (key: K) => void;
  action: ReactNode;
  tools?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="uw-workspace">
      <aside className="uw-sidebar">
        <div className="mb-5 hidden rounded-2xl border border-border/80 bg-background/80 px-3.5 py-3 lg:block">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-brand">
            {label}
          </p>
          <p className="mt-0.5 break-words font-display text-[15px] font-bold leading-snug text-foreground">
            {name}
          </p>
        </div>
        <SlideTabs
          label={label}
          value={active}
          onChange={(id) => {
            onChange(id);
            window.scrollTo(0, 0);
          }}
          items={tabs.map((t) => ({
            key: t.id,
            label: t.label,
            icon: t.icon,
            count: t.badge,
            dot: t.liveDot,
          }))}
        />
      </aside>
      <section className="uw-workarea">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-0.5 truncate text-xs font-medium text-brand lg:hidden">{name}</p>
            <h1 className="uw-title">{tabs.find((t) => t.id === active)?.label}</h1>
          </div>
          {action}
        </div>
        {tools && <WorkspaceTools tabs={tabs} onChange={onChange} />}
        <FadeIn key={active}>{children}</FadeIn>
      </section>
    </main>
  );
}

export function WorkTable({ headings, children }: { headings: string[]; children: ReactNode }) {
  return (
    <div className="uw-table-frame">
      <table className="uw-table">
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function WorkRow({ cells, onOpen }: { cells: ReactNode[]; onOpen: () => void }) {
  return (
    <tr onClick={onOpen}>
      {cells.map((content, i) => (
        <td key={i}>
          {i === 0 ? (
            <button type="button" aria-haspopup="dialog">
              {content}
            </button>
          ) : (
            content
          )}
        </td>
      ))}
    </tr>
  );
}
