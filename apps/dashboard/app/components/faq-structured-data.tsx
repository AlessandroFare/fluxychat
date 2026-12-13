/** FAQPage JSON-LD for pages that already render a visible FAQ list.
 * The questions and answers are the rendered ones, verbatim: structured
 * data must never claim copy the page does not show. */
export function FaqStructuredData({ faqs }: { faqs: readonly { q: string; a: string }[] }) {
  if (!faqs.length) return null;
  const payload = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(payload) }}
    />
  );
}
