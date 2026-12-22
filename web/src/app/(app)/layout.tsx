import { AppShell } from "@/components/shell/app-shell";
import { UploadProvider } from "@/components/upload/upload-provider";
import { Providers } from "../providers";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <UploadProvider>
        <AppShell>{children}</AppShell>
      </UploadProvider>
    </Providers>
  );
}
