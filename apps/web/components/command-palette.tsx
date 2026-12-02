'use client';

import { Command } from 'cmdk';
import { SearchIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/cn';
import type { NavSection } from './nav';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from './ui/dialog';

/**
 * Jump to any page the person may open (M13 plan 4.4): Ctrl or Cmd and K, or the search button in
 * the top bar. It lists exactly the menu's entries, `navFor`'s, so it never offers a page the
 * policy or the plan hides (AD-02).
 */
export function CommandPalette({
  sections,
  className,
}: {
  readonly sections: readonly NavSection[];
  readonly className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        data-testid="open-command-palette"
        className={cn(
          'flex min-h-11 items-center gap-2 rounded-control border border-transparent bg-card px-3 text-sm text-muted-foreground hover:text-foreground',
          className,
        )}
      >
        {/* A solid field, not a tint of the brand colour: its text meets 4.5 to 1 on any colour a
            company picks (AD-01). */}
        <SearchIcon aria-hidden="true" className="size-4" />
        <span className="flex-1 text-left">Go to a page</span>
        <kbd className="hidden rounded border border-border px-1.5 font-sans text-xs text-muted-foreground sm:inline">
          Ctrl K
        </kbd>
      </DialogTrigger>
      <DialogContent showClose={false} className="overflow-hidden p-0">
        <DialogTitle className="sr-only">Go to a page</DialogTitle>
        <DialogDescription className="sr-only">
          Type to find a page, then press Enter to open it.
        </DialogDescription>
        <Command label="Go to a page" className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border px-3">
            <SearchIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            <Command.Input
              placeholder="Type a page, such as Arrears"
              className="min-h-12 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
            />
          </div>
          <Command.List className="max-h-[60vh] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-6 text-center text-sm text-muted-foreground">
              No page by that name.
            </Command.Empty>
            {sections.map((section) => (
              <Command.Group
                key={section.key}
                heading={section.label ?? 'Start'}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {section.items.map((item) => (
                  <Command.Item
                    key={`${item.href}-${item.label}`}
                    // Matched on the page's name only: descriptions mention other pages ("Tasks" names
                    // receipts), which put the wrong page first.
                    value={item.label}
                    onSelect={() => go(item.href)}
                    className="flex min-h-11 cursor-pointer flex-col justify-center rounded-control px-2 py-1.5 text-sm data-[selected=true]:bg-accent"
                  >
                    <span className="font-medium">{item.label}</span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      {item.description}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
