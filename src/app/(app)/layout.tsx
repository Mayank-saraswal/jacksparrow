import type { Viewport } from "next";
import { AppSidebar } from "./_components/app-sidebar";
import { ProductTour } from "./_components/product-tour";

// Only the signed-in shell draws under the device cutouts. Leave pinch zoom on.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-visual",
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppSidebar>{children}</AppSidebar>
      <ProductTour />
    </>
  );
}
