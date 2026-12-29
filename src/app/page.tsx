/** `/` — the product itself. */
import BrainstormApp from "./_brainstorm/BrainstormApp";
import { RunLocally } from "./_brainstorm/RunLocally";

/**
 * The app needs its own local server, so the static build
 * (NEXT_PUBLIC_SITE=1) shows how to start one instead.
 */
export default function Page() {
  return process.env.NEXT_PUBLIC_SITE === "1" ? <RunLocally /> : <BrainstormApp />;
}
