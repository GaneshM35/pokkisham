import { PRIVACY_LEVELS, PRIVACY_LEVEL_LABELS } from '@pokkisham/shared-types';
import { DOCUMENT_CATEGORIES } from '@pokkisham/validation';
import { Button } from '@/components/ui/button';
import { DOCUMENT_CATEGORY_LABELS } from '@/lib/document-labels';
import type { DocumentListFilters } from '@/lib/document-query';
import type { DocumentPerson } from '@/lib/document-data';

export function DocumentFilters({
  filters,
  people,
}: {
  filters: DocumentListFilters;
  people: DocumentPerson[];
}) {
  return (
    <form
      method="get"
      className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <label className="space-y-1.5 text-sm sm:col-span-2 lg:col-span-2">
        <span className="font-medium text-text">Search</span>
        <input
          name="q"
          defaultValue={filters.q}
          placeholder="Search by title"
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        />
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Category</span>
        <select
          name="category"
          defaultValue={filters.category}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">All categories</option>
          {DOCUMENT_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {DOCUMENT_CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Privacy</span>
        <select
          name="privacy"
          defaultValue={filters.privacy}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">All privacy levels</option>
          {PRIVACY_LEVELS.map((privacy) => (
            <option key={privacy} value={privacy}>
              {PRIVACY_LEVEL_LABELS[privacy]}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Owner</span>
        <select
          name="owner"
          defaultValue={filters.owner}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Manager</span>
        <select
          name="manager"
          defaultValue={filters.manager}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1.5 text-sm">
        <span className="font-medium text-text">Sort</span>
        <select
          name="sort"
          defaultValue={filters.sort}
          className="block h-10 w-full rounded-md border border-border bg-surface px-3 text-sm"
        >
          <option value="newest">Newest</option>
          <option value="title">Title</option>
          <option value="category">Category</option>
          <option value="expiry">Expiry</option>
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="missing" value="1" defaultChecked={filters.missing} />
          Missing file
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="archived" value="1" defaultChecked={filters.archived} />
          Archived
        </label>
        <Button type="submit" size="sm">
          Apply
        </Button>
      </div>
    </form>
  );
}
