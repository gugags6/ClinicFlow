import type { ReactNode } from "react";
import { Icon } from "./icons";
import { buttonClasses } from "./button";

/** Plain GET form: works without JavaScript and keeps filters in the URL (shareable, bookmarkable). */
export function SearchForm({
  action,
  query,
  placeholder,
  children,
}: {
  action: string;
  query?: string;
  placeholder: string;
  children?: ReactNode;
}) {
  return (
    <form action={action} method="get" role="search" className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4">
      <div className="relative min-w-56 flex-1">
        <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <label htmlFor="search-q" className="sr-only">
          Search
        </label>
        <input
          id="search-q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder={placeholder}
          className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm shadow-sm placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
      </div>
      {children}
      <button type="submit" className={buttonClasses("secondary")}>
        Search
      </button>
    </form>
  );
}
