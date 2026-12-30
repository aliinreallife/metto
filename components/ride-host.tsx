"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

// Keep the timer, audio and notification code out of the empty planner.
// The player lives above the tabs and stays mounted during navigation.
const Player = dynamic(() => import("./ride-player").then(m => m.RidePlayer), { ssr: false });

export function RideHost() {
  const [needed, setNeeded] = useState(false);
  useEffect(() => {
    function prepare() { setNeeded(true); }
    window.addEventListener("metto:prepare-ride", prepare);
    // Controls can mount before the layout during hydration. A full offline
    // navigation can also land on a different tab with a ride in progress.
    if (document.querySelector("[data-ride-entry]")) prepare();
    try { if (sessionStorage.getItem("metto.ride.v1")) prepare(); }
    catch { /* Storage is optional. */ }
    return () => window.removeEventListener("metto:prepare-ride", prepare);
  }, []);
  return needed ? <Player /> : null;
}
