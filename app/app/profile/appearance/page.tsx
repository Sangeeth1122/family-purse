import { ScreenHead } from "@/components/ui";
import ThemePicker from "@/components/theme-picker";

export default function AppearancePage() {
  return (
    <div className="min-h-screen pb-6">
      <ScreenHead title="Appearance" back="/app/profile" />
      <ThemePicker />
    </div>
  );
}
