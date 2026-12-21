export function StatusBadge({
  tone = "lime",
  label,
  pulse = false,
}: {
  tone?: "lime" | "cyan" | "muted" | "danger";
  label: string;
  pulse?: boolean;
}) {
  const styles = {
    lime: "border-[#b7f34a]/30 bg-[#b7f34a]/10 text-[#b7f34a]",
    cyan: "border-[#35c9e8]/30 bg-[#35c9e8]/10 text-[#35c9e8]",
    muted: "border-white/12 bg-white/5 text-[#93a1b5]",
    danger: "border-[#ff5c6c]/30 bg-[#ff5c6c]/10 text-[#ff5c6c]",
  }[tone];

  const dot = {
    lime: "bg-[#b7f34a]",
    cyan: "bg-[#35c9e8]",
    muted: "bg-[#93a1b5]",
    danger: "bg-[#ff5c6c]",
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${styles}`}
    >
      <span className="relative flex h-2 w-2" aria-hidden="true">
        {pulse && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${dot}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${dot}`} />
      </span>
      {label}
    </span>
  );
}
