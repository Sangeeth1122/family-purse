import LoadingShell from "@/components/loading-shell";

/** Shown the instant the screen is tapped, while the server fetches. Without
 *  one of these, Next waits for the whole page before painting anything and
 *  the tap feels like nothing happened. */
export default function Loading() {
  return <LoadingShell />;
}
