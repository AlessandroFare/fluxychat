import { VerticalUseCasePage, verticalPageMetadata } from "../landing/vertical-use-case";
import { verticalLandingBySlug } from "@/lib/vertical-landing";

const page = verticalLandingBySlug("operations")!;

export const metadata = verticalPageMetadata(page);

export default function OperationsPage() {
  return <VerticalUseCasePage page={page} />;
}
