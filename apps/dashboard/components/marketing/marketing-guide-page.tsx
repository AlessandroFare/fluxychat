import Link from "next/link";
import type { GuideContent, RelatedGuide } from "@/lib/guides/types";
import { DEVTO_SOCKET_FLEET_ARTICLE } from "@/lib/marketing-links";
import { Button } from "~/components/ui/button";
import { StackBlitzButton } from "@/components/stackblitz-button";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { MarketingShell } from "../../app/components/marketing-shell";
import styles from "../../app/landing/landing-c.module.css";

interface MarketingGuidePageProps {
  content: GuideContent;
  path: string;
  relatedGuides?: readonly RelatedGuide[];
}

export function MarketingGuidePage({
  content,
  path,
  relatedGuides = [],
}: MarketingGuidePageProps) {
  const { title, subtitle, sections, seoTopics } = content;

  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.guidesPage}`}>
      <article className={styles.guideArticle}>
        <nav aria-label="Breadcrumb" className={styles.guideCrumb}>
          <Link href="/guides" className={styles.guideCrumbLink}>
            ← All guides
          </Link>
          <span aria-hidden="true" className={styles.guideCrumbSep}>
            ·
          </span>
          <Link href={HOSTED_PATHS.landing} className={styles.guideCrumbLink}>
            Home
          </Link>
        </nav>

        <p className={`${styles.pageEyebrow} ${styles.guideKicker}`}>Guide</p>
        <h1 className={styles.pageTitle}>{title}</h1>
        <p className={styles.pageLede}>{subtitle}</p>

        {content.stackblitzTemplateId ? (
          <div className={styles.guideStackblitz}>
            <StackBlitzButton
              templateId={content.stackblitzTemplateId}
              label={content.stackblitzLabel}
            />
          </div>
        ) : null}

        <div className={styles.guideBody}>
          {sections.map((section) => (
            <section
              key={section.id ?? section.title}
              id={section.id}
              className={styles.guideSection}
            >
              <h2 className={styles.guideSectionTitle}>{section.title}</h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph.slice(0, 48)} className={styles.guidePara}>
                  {paragraph}
                </p>
              ))}
              {section.bullets ? (
                <ul className={styles.guideList}>
                  {section.bullets.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {section.code ? (
                <pre className={styles.guideCode}>
                  <code>{section.code}</code>
                </pre>
              ) : null}
              {section.link ? (
                <p className={styles.guideSectionLink}>
                  <a
                    href={section.link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {section.link.title} →
                  </a>
                </p>
              ) : null}
            </section>
          ))}
        </div>

        {relatedGuides.length > 0 ? (
          <nav className={styles.guideRelated}>
            <p className={styles.guideRelatedTitle}>Related guides</p>
            <ul className={styles.guideRelatedList}>
              {relatedGuides.map((guide) => (
                <li key={guide.href} className={styles.guideRelatedItem}>
                  <Link href={guide.href} className={styles.guideRelatedLink}>
                    {guide.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <section className={styles.guideCta}>
          <h2 className={styles.guideCtaTitle}>Production next step</h2>
          <p className={styles.guideCtaText}>
            FluxyChat packages the same stack: RoomDurableObject, D1 history, multi-tenant JWT,
            reconnect-aware SDK, and operator console. MIT self-host or hosted beta.
          </p>
          <div className={styles.guideCtaActions}>
            <Button asChild className="min-h-11">
              <Link href={HOSTED_PATHS.getStarted}>Get started</Link>
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link href={HOSTED_PATHS.compare}>Compare vendors</Link>
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <a href={DEVTO_SOCKET_FLEET_ARTICLE.href} target="_blank" rel="noopener noreferrer">
                Dev.to walkthrough
              </a>
            </Button>
          </div>
        </section>

        <div className={styles.guideMeta}>
          <p>Topics: {seoTopics.join(" · ")}</p>
          <p>Canonical path: {path}</p>
        </div>
      </article>
    </MarketingShell>
  );
}
