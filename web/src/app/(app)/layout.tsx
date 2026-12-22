import { AppShell } from "@/components/shell/app-shell";
import { Providers } from "../providers";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <AppShell>{children}</AppShell>
    </Providers>
  );
}
