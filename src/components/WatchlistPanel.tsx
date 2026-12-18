import { ArrowLeft, Download, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { parseSearchInput } from '../services/scanner';
import type { WatchlistEntry } from '../services/watchlist';
import { shortAddr } from '../utils/format';

interface WatchlistPanelProps {
  entries: WatchlistEntry[];
  activeQuery: string;
  onSelect: (query: string) => void;
  onAdd: (query: string, label: string, note: string) => void;
  onRemove: (id: string) => void;
}

export function WatchlistPanel({
  entries,
  activeQuery,
  onSelect,
  onAdd,
  onRemove,
}: WatchlistPanelProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const submitAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = query.trim();
    const parsed = parseSearchInput(cleaned);
    if (parsed.kind === 'invalid') {
      setFormErr('Use a valid 0x address or <id>.<cpu>.tape');
      return;
    }
    setFormErr(null);
    onAdd(cleaned, label.trim() || shortAddr(cleaned), note.trim());
    setQuery('');
    setLabel('');
    setNote('');
    setShowAdd(false);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(entries, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tapebank-watchlist.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="glass-panel rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e4de] pb-3.5">
        <div>
          <h3 className="flex items-center gap-2 text-base font-extrabold tracking-tight text-[#161a1e]">
            <Star className="h-4 w-4 text-[#d99b00]" />
            Whale &amp; Site Watchlist
          </h3>
          <p className="mt-0.5 text-xs text-[#59636d]">
            Save whale wallets or <code>.tape</code> DeWEB sites for one-click tracking across all chains.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={exportJson}
            disabled={entries.length === 0}
            title="Export watchlist JSON"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#d9d8d2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#59636d] transition hover:border-[#171717] hover:text-[#161a1e] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
          {showAdd ? (
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setFormErr(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              title="Add address or .tape site"
              className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-[#171717] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#30302f]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Entry
            </button>
          )}
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={submitAdd}
          className="mt-4 space-y-2.5 rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-4 text-xs"
        >
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setFormErr(null);
            }}
            placeholder="0x... or 4246.0.tape"
            className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-[#161a1e] placeholder-[#8b919a] focus:border-[#171717] focus:outline-none"
          />
          {formErr && (
            <p className="text-[11px] font-medium text-rose-600">{formErr}</p>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Label (e.g. Top Miner Whale)"
              className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 text-[#161a1e] placeholder-[#8b919a] focus:border-[#171717] focus:outline-none"
            />
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note"
              className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 text-[#161a1e] placeholder-[#8b919a] focus:border-[#171717] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-lg border-[1.5px] border-[#171717] bg-[#ffe585] py-2 font-bold text-[#161a1e] transition hover:bg-[#facc15]"
          >
            Save to Watchlist
          </button>
        </form>
      )}

      <div className="mt-4 space-y-2">
        {entries.length === 0 ? (
          <div className="rounded-xl border border-[#dfded8] bg-[#faf9f5] py-10 text-center text-xs text-[#6b7280]">
            No saved wallets or containers yet. Click{' '}
            <span className="font-bold text-[#161a1e]">Add Entry</span> or star
            any wallet from its portfolio page.
          </div>
        ) : (
          entries.map((item) => {
            const active =
              activeQuery.toLowerCase() === item.query.toLowerCase();
            return (
              <div
                key={item.id}
                className={`group flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                  active
                    ? 'border-[#171717] bg-[#ffe585]/35'
                    : 'border-[#e5e4de] bg-[#faf9f5] hover:border-[#171717] hover:bg-white'
                }`}
              >
                <button
                  onClick={() => onSelect(item.query)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate text-xs font-bold text-[#161a1e]">
                    {item.label}
                  </div>
                  <div className="truncate font-mono text-[11px] text-sky-700">
                    {shortAddr(item.query, 10, 8)}
                  </div>
                  {item.note && (
                    <div className="mt-0.5 truncate text-[11px] text-[#6b7280]">
                      {item.note}
                    </div>
                  )}
                </button>
                <button
                  onClick={() => onRemove(item.id)}
                  className="rounded-md p-1.5 text-[#6b7280] transition hover:bg-[#ecebe5] hover:text-rose-600"
                  title="Remove"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
