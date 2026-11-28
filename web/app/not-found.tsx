import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="py-32 text-center">
      <div className="text-6xl font-semibold tracking-tight text-gradient-eq">404</div>
      <p className="mt-3 text-sm text-muted">This page doesn&apos;t exist.</p>
      <ButtonLink href="/" variant="secondary" size="md" className="mt-6">Back to explore</ButtonLink>
    </div>
  );
}
