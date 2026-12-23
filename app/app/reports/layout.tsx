import { IconChartBar } from "@tabler/icons-react";
import { Empty, ScreenHead } from "@/components/ui";

/**
 * The first set of reports is parked while the new ones are being designed:
 * they were built before spends were Family or Personal and would show wrong
 * figures. Returning `children` here brings them back.
 */
export default function ReportsLayout() {
  return (
    <div className="min-h-screen pb-10">
      <ScreenHead title="Reports" back="/app/dashboard" />
      <Empty icon={<IconChartBar size={22} />} title="Being designed">
        Reports are the last piece. Until then, Home and Entries show where the money went.
      </Empty>
    </div>
  );
}
