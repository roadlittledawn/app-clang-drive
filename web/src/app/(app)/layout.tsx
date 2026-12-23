import { AppShell } from "@/components/shell/app-shell";
import { ToastProvider } from "@/components/toast/toast-provider";
import { UploadProvider } from "@/components/upload/upload-provider";
import { Providers } from "../providers";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <ToastProvider>
        <UploadProvider>
          <AppShell>{children}</AppShell>
        </UploadProvider>
      </ToastProvider>
    </Providers>
  );
}
