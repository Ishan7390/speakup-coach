import { lazy, Suspense } from "react";
import { Desk } from "./screens/Desk";
import { Processing } from "./screens/Processing";
import { Report } from "./screens/Report";
import { Compare } from "./screens/Compare";
import { useRoute } from "./lib/util";

// The interview room carries the ElevenLabs WebRTC client, so it loads only when it is opened.
const Interview = lazy(() => import("./screens/Interview").then((m) => ({ default: m.Interview })));

export function App() {
  const [page, a, b] = useRoute();
  switch (page) {
    case "interview":
      return (
        <Suspense fallback={<div className="room" />}>
          <Interview />
        </Suspense>
      );
    case "processing":
      return <Processing />;
    case "report":
      return a ? <Report id={a} /> : <Desk />;
    case "compare":
      return a && b ? <Compare a={a} b={b} /> : <Desk />;
    default:
      return <Desk />;
  }
}
