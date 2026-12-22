import { DEFAULT_NOTICE_OFFSETS } from '@pokkisham/validation';

export function NoticeOffsetFields({ selected }: { selected: number[] }) {
  const options = [...new Set([...DEFAULT_NOTICE_OFFSETS, ...selected])].sort((a, b) => b - a);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Notice offsets</legend>
      <p className="text-xs text-text-muted">
        Days before the due date. In-app notices use generic text only.
      </p>
      <div className="flex flex-wrap gap-3">
        {options.map((offset) => (
          <label key={offset} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="noticeOffsets"
              value={offset}
              defaultChecked={selected.includes(offset)}
            />
            {offset === 0 ? 'Due date' : offset === 1 ? '1 day' : `${offset} days`}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
