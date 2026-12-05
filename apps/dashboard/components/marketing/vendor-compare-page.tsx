import Link from "next/link";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { MarketingShell } from "../../app/components/marketing-shell";

export interface VendorCompareContent {
  vendorName: string;
  path: string;
  intro: string;
  sourceUrl: string;
  sourceLabel: string;
  asOf: string;
  priceRows: readonly { plan: string; list: string }[];
  notes: readonly string[];
  buying: readonly string[];
  stayWith: readonly string[];
  migration: readonly string[];
}

export function VendorComparePage({ content }: { content: VendorCompareContent }) {
  return (
    <MarketingShell className="py-16">
      <p className="text-sm text-muted-foreground">
        <Link href={HOSTED_PATHS.compare} className="text-brand underline underline-offset-2">
          ← Compare
        </Link>
      </p>
      <h1 className="mt-4 font-heading text-3xl font-bold tracking-tight sm:text-4xl">
        FluxyChat vs {content.vendorName}
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{content.intro}</p>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Numbers below are from{" "}
        <a href={content.sourceUrl} className="text-brand underline underline-offset-2">
          {content.sourceLabel}
        </a>{" "}
        as of {content.asOf}. They change. Open that page before you sign anything.
      </p>

      <h2 className="mt-10 font-heading text-xl font-semibold">Public list price</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        {content.priceRows.map((row) => (
          <li key={row.plan}>
            <span className="font-medium text-foreground">{row.plan}.</span> {row.list}
          </li>
        ))}
      </ul>
      {content.notes.map((note) => (
        <p key={note.slice(0, 32)} className="mt-4 max-w-2xl text-sm text-muted-foreground">
          {note}
        </p>
      ))}

      <h2 className="mt-10 font-heading text-xl font-semibold">What you are actually buying</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        {content.buying.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>

      <h2 className="mt-10 font-heading text-xl font-semibold">When to stay with {content.vendorName}</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        {content.stayWith.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>

      <h2 className="mt-10 font-heading text-xl font-semibold">Migration sketch</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        {content.migration.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>
      <p className="mt-6 max-w-2xl text-sm text-muted-foreground">
        Worked example with the scenario math:{" "}
        <Link href={HOSTED_PATHS.compare} className="text-brand underline underline-offset-2">
          the parity table on /compare
        </Link>
        .
      </p>
    </MarketingShell>
  );
}
