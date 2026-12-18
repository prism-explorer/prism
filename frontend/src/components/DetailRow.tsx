import Link from "next/link";

interface Props {
  label: string;
  value: string;
  mono?: boolean;
  /** Turns the value into a link, for values that name another record. */
  link?: string;
}

/** One label and value row in a description list detail card. */
export default function DetailRow({ label, value, mono, link }: Props) {
  return (
    <>
      <dt className="text-prism-muted text-sm shrink-0 col-start-1">{label}</dt>
      <dd
        className={`text-sm text-right break-all col-start-2 m-0 ${mono ? "font-mono" : ""}`}
      >
        {link ? (
          <Link href={link} className="text-prism-accent hover:underline">
            {value}
          </Link>
        ) : (
          value
        )}
      </dd>
    </>
  );
}
