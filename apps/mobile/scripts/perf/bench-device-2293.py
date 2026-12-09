#!/usr/bin/env python3
"""
Reproducible Pixel 5 benchmark for MYS-2293 (cold open, real scroll, warm switch, RSS).
Parses Android 16 `dumpsys gfxinfo <pkg> framestats` (both HISTOGRAM and PROFILEDATA),
`am start -W`, `dumpsys meminfo`, and attached View count.
Follows 1324 measurement discipline: >= 5 runs, reports median and [min, max].
"""
import argparse
import json
import os
import re
import statistics
import subprocess
import time

ADB_ENV = os.environ.copy()
ADB_ENV["ANDROID_HOME"] = "/home/zzt/android-sdk"
ADB_ENV["ANDROID_SDK_ROOT"] = "/home/zzt/android-sdk"
ADB_ENV["PATH"] = f"/home/zzt/android-sdk/platform-tools:{ADB_ENV.get('PATH', '')}"

PKG = "ai.multica.mobile.dev"
ISSUE_URI = "multica://myswy-workspace/issue/01a15e9b-3eee-7c3f-a63b-186244dabd3a"


def adb(serial: str, *args: str, timeout: int = 30) -> str:
    cmd = ["adb", "-s", serial, *args]
    res = subprocess.run(cmd, capture_output=True, text=True, env=ADB_ENV, timeout=timeout)
    if res.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)} failed ({res.returncode}): {res.stderr.strip()}")
    return res.stdout


def is_app_focused(serial: str) -> bool:
    out = adb(serial, "shell", "dumpsys", "window")
    for line in out.splitlines():
        if "mCurrentFocus" in line and PKG in line:
            return True
    return False


def parse_framestats(gfx_out: str) -> dict:
    lines = gfx_out.splitlines()
    header_idx = None
    for i, line in enumerate(lines):
        if line.startswith("Flags,") and "IntendedVsync" in line and "FrameCompleted" in line:
            header_idx = i
            break

    frame_durations_ms = []
    if header_idx is not None:
        cols = lines[header_idx].strip().split(",")
        idx_intended = cols.index("IntendedVsync")
        idx_completed = cols.index("FrameCompleted")

        for line in lines[header_idx + 1 :]:
            if line.startswith("---PROFILEDATA---") or not line.strip():
                break
            parts = line.strip().rstrip(",").split(",")
            if len(parts) <= max(idx_intended, idx_completed):
                continue
            try:
                intended = int(parts[idx_intended])
                completed = int(parts[idx_completed])
            except ValueError:
                continue
            if intended <= 0 or completed <= 0 or completed < intended:
                continue
            dur_ms = (completed - intended) / 1_000_000.0
            if 0.0 < dur_ms < 60_000.0:
                frame_durations_ms.append(dur_ms)

    def grab(pattern, cast=float):
        m = re.search(pattern, gfx_out)
        return cast(m.group(1)) if m else None

    total_frames = grab(r"Total frames rendered:\s+(\d+)", int)
    janky_frames = grab(r"Janky frames:\s+(\d+)", int)
    janky_pct = grab(r"Janky frames:\s+\d+\s+\(([0-9.]+)%\)", float)
    p50_sys = grab(r"50th percentile:\s+(\d+)ms", float)
    p90_sys = grab(r"90th percentile:\s+(\d+)ms", float)
    p95_sys = grab(r"95th percentile:\s+(\d+)ms", float)
    p99_sys = grab(r"99th percentile:\s+(\d+)ms", float)
    slow_ui = grab(r"Number Slow UI thread:\s+(\d+)", int)
    missed_vsync = grab(r"Number Missed Vsync:\s+(\d+)", int)
    attached_views = grab(r"Total attached Views\s*:\s*(\d+)", int)

    hist_frames = []
    hist_m = re.search(r"HISTOGRAM:\s+(.+)", gfx_out)
    if hist_m:
        for pair in hist_m.group(1).strip().split():
            m2 = re.match(r"(\d+)ms=(\d+)", pair)
            if m2:
                ms_val = int(m2.group(1))
                cnt = int(m2.group(2))
                if cnt > 0:
                    hist_frames.extend([float(ms_val)] * cnt)

    n = len(frame_durations_ms)
    if n > 0:
        s_sorted = sorted(frame_durations_ms)
        avg_ms = sum(s_sorted) / n
        p50_ms = s_sorted[min(n - 1, int(0.50 * n))]
        p95_ms = s_sorted[min(n - 1, int(0.95 * n))]
        p99_ms = s_sorted[min(n - 1, int(0.99 * n))]
        max_ms = s_sorted[-1]
        over_32_pct = 100.0 * sum(1 for x in s_sorted if x > 32.0) / n
        over_100 = sum(1 for x in s_sorted if x > 100.0)
        over_200 = sum(1 for x in s_sorted if x > 200.0)
    else:
        avg_ms = p50_ms = p95_ms = p99_ms = max_ms = over_32_pct = 0.0
        over_100 = over_200 = 0

    hn = len(hist_frames)
    if hn > 0:
        hist_avg = sum(hist_frames) / hn
        hist_over_32_pct = 100.0 * sum(1 for x in hist_frames if x > 32.0) / hn
        hist_over_100 = sum(1 for x in hist_frames if x > 100.0)
        hist_over_200 = sum(1 for x in hist_frames if x > 200.0)
        hist_max = max(hist_frames)
    else:
        hist_avg = hist_over_32_pct = hist_max = 0.0
        hist_over_100 = hist_over_200 = 0

    return {
        "total_frames": total_frames or hn,
        "janky_frames": janky_frames,
        "janky_pct": janky_pct,
        "sys_p50_ms": p50_sys,
        "sys_p90_ms": p90_sys,
        "sys_p95_ms": p95_sys,
        "sys_p99_ms": p99_sys,
        "slow_ui": slow_ui,
        "missed_vsync": missed_vsync,
        "attached_views": attached_views,
        "hist_count": hn,
        "hist_avg_ms": round(hist_avg, 2),
        "hist_over_32_pct": round(hist_over_32_pct, 2),
        "hist_over_100": hist_over_100,
        "hist_over_200": hist_over_200,
        "hist_max_ms": hist_max,
        "profile_count": n,
        "profile_avg_ms": round(avg_ms, 2),
        "profile_p50_ms": round(p50_ms, 2),
        "profile_p95_ms": round(p95_ms, 2),
        "profile_p99_ms": round(p99_ms, 2),
        "profile_max_ms": round(max_ms, 2),
        "profile_over_32_pct": round(over_32_pct, 2),
        "profile_over_100": over_100,
        "profile_over_200": over_200,
    }


def get_meminfo_mb(serial: str) -> dict:
    out = adb(serial, "shell", "dumpsys", "meminfo", PKG)
    pss_m = re.search(r"TOTAL PSS:\s+(\d+)", out)
    rss_m = re.search(r"TOTAL RSS:\s+(\d+)", out)
    views_m = re.search(r"Views:\s+(\d+)", out)
    if not pss_m:
        m = re.search(r"^\s*TOTAL\s+(\d+)", out, re.MULTILINE)
        pss_kb = int(m.group(1)) if m else 0
    else:
        pss_kb = int(pss_m.group(1))
    rss_kb = int(rss_m.group(1)) if rss_m else 0
    return {
        "pss_mb": round(pss_kb / 1024.0, 1),
        "rss_mb": round(rss_kb / 1024.0, 1),
        "views": int(views_m.group(1)) if views_m else None,
    }


def parse_am_start_total_time(out: str) -> int:
    m = re.search(r"TotalTime:\s+(\d+)", out)
    return int(m.group(1)) if m else -1


def is_issue_on_screen(serial: str, marker: str = "MYS-2293") -> bool:
    """Hard verification that MYS-2293 is actually rendered (not login/error)."""
    try:
        adb(serial, "shell", "uiautomator", "dump", "/sdcard/ui-verify.xml", timeout=15)
        xml = adb(serial, "shell", "cat", "/sdcard/ui-verify.xml", timeout=10)
        return marker in xml
    except Exception:
        return False


def parse_perf_logs(serial: str) -> list:
    out = adb(serial, "logcat", "-d")
    events = []
    for line in out.splitlines():
        if "[PERF:ISSUE_DETAIL]" in line:
            m = re.search(r"(\{\"event\":.*\})", line)
            if m:
                try:
                    events.append(json.loads(m.group(1)))
                except json.JSONDecodeError:
                    pass
    return events


def measure_cold_open(serial: str, rounds: int) -> list:
    results = []
    for r in range(rounds):
        adb(serial, "shell", "am", "force-stop", PKG)
        time.sleep(1.2)
        adb(serial, "logcat", "-c")
        out = adb(
            serial,
            "shell",
            "am",
            "start",
            "-W",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            ISSUE_URI,
            PKG,
        )
        total_time_ms = parse_am_start_total_time(out)
        time.sleep(4.5)
        assert is_app_focused(serial), "App lost focus during cold open!"
        if r == 0:
            assert is_issue_on_screen(serial), "MYS-2293 NOT visible on screen during cold open (logged out?)!"
        gfx = adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "framestats")
        fs = parse_framestats(gfx)
        mem = get_meminfo_mb(serial)
        perf_logs = parse_perf_logs(serial)
        interactive = next((e["ms"] for e in perf_logs if e.get("event") == "timeline_ready"), None)
        results.append(
            {
                "round": r + 1,
                "am_total_time_ms": total_time_ms,
                "open_gfx": fs,
                "mem_after_open": mem,
                "js_interactive_ms": interactive,
                "perf_logs": perf_logs,
            }
        )
        print(
            f"  [cold {r+1}/{rounds}] amTotal={total_time_ms}ms "
            f"openP95={fs['sys_p95_ms']}ms maxFrame={fs['hist_max_ms']}ms (>200ms:{fs['hist_over_200']}) "
            f"views={fs['attached_views']} RSS={mem['rss_mb']}MB jsInteractive={interactive}",
            flush=True,
        )
    return results


def get_scrollview_swipe_bounds(serial: str) -> tuple[int, int, int]:
    """Read the actual on-screen ScrollView bounds so swipes stay strictly inside
    the scrollable region across any screen height / wm override size."""
    adb(serial, "shell", "uiautomator", "dump", "/sdcard/ui-sv.xml", timeout=15)
    xml = adb(serial, "shell", "cat", "/sdcard/ui-sv.xml", timeout=10)
    m = re.search(
        r'class="android\.widget\.ScrollView"[^>]*scrollable="true"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
        xml,
    )
    if not m:
        return (540, 450, 1450)
    x1, y1, x2, y2 = map(int, m.groups())
    cx = (x1 + x2) // 2
    pad = max(120, int((y2 - y1) * 0.14))
    top_y = y1 + pad
    bot_y = y2 - pad
    return (cx, top_y, bot_y)


def dump_visible_texts(serial: str) -> list[str]:
    adb(serial, "shell", "uiautomator", "dump", "/sdcard/ui-check.xml", timeout=15)
    xml = adb(serial, "shell", "cat", "/sdcard/ui-check.xml", timeout=10)
    return [t for t in re.findall(r'text="([^"]+)"', xml) if len(t) > 2][:20]


def measure_scroll(serial: str, rounds: int) -> list:
    results = []
    swipe_bounds = None
    for r in range(rounds):
        # Clean process per round so each round starts identically on top of MYS-2293
        adb(serial, "shell", "am", "force-stop", PKG)
        time.sleep(1.0)
        adb(serial, "shell", "am", "start", "-W", "-n", f"{PKG}/.MainActivity")
        time.sleep(2.5)
        adb(
            serial,
            "shell",
            "am",
            "start",
            "-W",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            ISSUE_URI,
            PKG,
        )
        time.sleep(4.0)
        assert is_app_focused(serial), "App lost focus before scroll!"
        if r == 0:
            assert is_issue_on_screen(serial), "MYS-2293 NOT visible before scroll (logged out?)!"
            swipe_bounds = get_scrollview_swipe_bounds(serial)
            texts_before = dump_visible_texts(serial)
        cx, top_y, bot_y = swipe_bounds
        mem_before = get_meminfo_mb(serial)

        adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "reset")
        time.sleep(0.25)

        # 14 downward swipes across header + sub-issues + comments + 4 upward swipes
        # strictly inside the measured ScrollView bounds (never hitting composer or gesture nav)
        for _ in range(14):
            adb(serial, "shell", "input", "swipe", str(cx), str(bot_y), str(cx), str(top_y), "280")
            time.sleep(0.32)
        for _ in range(4):
            adb(serial, "shell", "input", "swipe", str(cx), str(top_y), str(cx), str(bot_y), "280")
            time.sleep(0.32)

        time.sleep(0.4)
        assert is_app_focused(serial), "App lost focus during scroll!"
        if r == 0:
            texts_after = dump_visible_texts(serial)
            assert texts_after != texts_before, f"Scroll did NOT move content! bounds={swipe_bounds}"
        gfx = adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "framestats")
        fs = parse_framestats(gfx)
        mem_after = get_meminfo_mb(serial)
        results.append(
            {
                "round": r + 1,
                "scroll_gfx": fs,
                "mem_before": mem_before,
                "mem_after": mem_after,
                "scroll_rss_growth_mb": round(mem_after["rss_mb"] - mem_before["rss_mb"], 1),
            }
        )
        print(
            f"  [scroll {r+1}/{rounds}] frames={fs['total_frames']} "
            f"histAvg={fs['hist_avg_ms']}ms sysP95={fs['sys_p95_ms']}ms sysP99={fs['sys_p99_ms']}ms "
            f"jank={fs['janky_pct']}% >32ms={fs['hist_over_32_pct']}% max={fs['hist_max_ms']}ms "
            f"profAvg={fs['profile_avg_ms']}ms profP95={fs['profile_p95_ms']}ms "
            f"views={fs['attached_views']} RSS={mem_before['rss_mb']}->{mem_after['rss_mb']}MB",
            flush=True,
        )
    return results


def tap_jump_to_bottom_fab(serial: str) -> bool:
    """Locate and tap the Jump-to-bottom FAB via uiautomator bounds."""
    adb(serial, "shell", "uiautomator", "dump", "/sdcard/ui-fab.xml", timeout=15)
    xml = adb(serial, "shell", "cat", "/sdcard/ui-fab.xml", timeout=10)
    # Match Chinese ("跳到底部") or English ("Jump to bottom") accessibility label
    m = re.search(
        r'content-desc="(?:[^"]*(?:底部|bottom)[^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
        xml,
        re.IGNORECASE,
    )
    if not m:
        # Fallback: standard bottom-right FAB location on 1080x2340 Pixel 5
        adb(serial, "shell", "input", "tap", "980", "1950")
        return False
    x1, y1, x2, y2 = map(int, m.groups())
    cx = (x1 + x2) // 2
    cy = (y1 + y2) // 2
    adb(serial, "shell", "input", "tap", str(cx), str(cy))
    return True


def measure_deep_scroll(serial: str, rounds: int) -> list:
    """Jump to bottom of live 1,597-entry timeline and scroll 10 up + 4 down."""
    results = []
    swipe_bounds = None
    for r in range(rounds):
        adb(serial, "shell", "am", "force-stop", PKG)
        time.sleep(1.0)
        adb(
            serial,
            "shell",
            "am",
            "start",
            "-W",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            ISSUE_URI,
            PKG,
        )
        time.sleep(4.2)
        assert is_app_focused(serial), "App lost focus before deep scroll!"
        if r == 0:
            assert is_issue_on_screen(serial), "MYS-2293 NOT visible before deep scroll!"
            swipe_bounds = get_scrollview_swipe_bounds(serial)
        cx, top_y, bot_y = swipe_bounds
        tap_jump_to_bottom_fab(serial)
        time.sleep(1.5)
        if r == 0:
            texts_before = dump_visible_texts(serial)
        mem_before = get_meminfo_mb(serial)

        adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "reset")
        time.sleep(0.25)

        for _ in range(10):
            adb(serial, "shell", "input", "swipe", str(cx), str(top_y), str(cx), str(bot_y), "280")
            time.sleep(0.32)
        for _ in range(4):
            adb(serial, "shell", "input", "swipe", str(cx), str(bot_y), str(cx), str(top_y), "280")
            time.sleep(0.32)

        time.sleep(0.4)
        assert is_app_focused(serial), "App lost focus during deep scroll!"
        if r == 0:
            texts_after = dump_visible_texts(serial)
            assert texts_after != texts_before, f"Deep scroll did NOT move content! bounds={swipe_bounds}"
        gfx = adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "framestats")
        fs = parse_framestats(gfx)
        mem_after = get_meminfo_mb(serial)
        results.append(
            {
                "round": r + 1,
                "deep_gfx": fs,
                "mem_before": mem_before,
                "mem_after": mem_after,
                "deep_rss_growth_mb": round(mem_after["rss_mb"] - mem_before["rss_mb"], 1),
            }
        )
        print(
            f"  [deep {r+1}/{rounds}] frames={fs['total_frames']} "
            f"histAvg={fs['hist_avg_ms']}ms sysP95={fs['sys_p95_ms']}ms sysP99={fs['sys_p99_ms']}ms "
            f"jank={fs['janky_pct']}% >32ms={fs['hist_over_32_pct']}% max={fs['hist_max_ms']}ms "
            f"profAvg={fs['profile_avg_ms']}ms profP95={fs['profile_p95_ms']}ms "
            f"views={fs['attached_views']} RSS={mem_before['rss_mb']}->{mem_after['rss_mb']}MB",
            flush=True,
        )
    return results


def measure_warm_reopen(serial: str, rounds: int) -> list:
    adb(serial, "shell", "am", "force-stop", PKG)
    time.sleep(1.0)
    adb(serial, "shell", "am", "start", "-W", "-n", f"{PKG}/.MainActivity")
    time.sleep(3.5)
    assert is_app_focused(serial), "App not focused on inbox!"
    mem_inbox = get_meminfo_mb(serial)
    print(f"  [inbox baseline] RSS={mem_inbox['rss_mb']}MB PSS={mem_inbox['pss_mb']}MB views={mem_inbox['views']}", flush=True)

    results = []
    for r in range(rounds):
        adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "reset")
        adb(serial, "logcat", "-c")
        time.sleep(0.2)
        adb(
            serial,
            "shell",
            "am",
            "start",
            "-W",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            ISSUE_URI,
            PKG,
        )
        time.sleep(2.8)
        assert is_app_focused(serial), f"App lost focus during warm open round {r+1}!"
        gfx = adb(serial, "shell", "dumpsys", "gfxinfo", PKG, "framestats")
        fs = parse_framestats(gfx)
        mem = get_meminfo_mb(serial)
        perf_logs = parse_perf_logs(serial)
        interactive = next((e["ms"] for e in perf_logs if e.get("event") == "timeline_ready"), None)
        rss_delta = round(mem["rss_mb"] - mem_inbox["rss_mb"], 1)
        results.append(
            {
                "round": r + 1,
                "warm_gfx": fs,
                "mem_inbox": mem_inbox,
                "mem_issue": mem,
                "rss_delta_mb": rss_delta,
                "js_interactive_ms": interactive,
                "perf_logs": perf_logs,
            }
        )
        print(
            f"  [warm {r+1}/{rounds}] frames={fs['total_frames']} histAvg={fs['hist_avg_ms']}ms "
            f"sysP95={fs['sys_p95_ms']}ms max={fs['hist_max_ms']}ms >32ms={fs['hist_over_32_pct']}% "
            f"views={fs['attached_views']} RSS_delta={rss_delta}MB jsInteractive={interactive}",
            flush=True,
        )
        # Tap in-app top-left Back button (around x=70, y=180) instead of hardware back so we always pop to Inbox cleanly
        adb(serial, "shell", "input", "keyevent", "4")
        time.sleep(1.5)
        if not is_app_focused(serial):
            adb(serial, "shell", "am", "start", "-W", "-n", f"{PKG}/.MainActivity")
            time.sleep(2.0)
    return results


def summarize(vals):
    clean = [v for v in vals if v is not None]
    if not clean:
        return None
    return {
        "median": round(statistics.median(clean), 2),
        "min": round(min(clean), 2),
        "max": round(max(clean), 2),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--serial", default="10.213.251.105:5555")
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--label", default="baseline")
    parser.add_argument("--deep-scroll", action="store_true", help="Also run 5-round deep 1,597-comment scroll")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    ver_out = adb(args.serial, "shell", "dumpsys", "package", PKG)
    vn = re.search(r"versionName=(\S+)", ver_out)
    vc = re.search(r"versionCode=(\d+)", ver_out)
    version_name = vn.group(1) if vn else "unknown"
    version_code = int(vc.group(1)) if vc else -1
    print(f"=== Benchmarking {args.label} ({PKG} v{version_name} / {version_code}) on {args.serial} ({args.rounds} rounds) ===", flush=True)

    print("\n1) Cold launch -> MYS-2293:", flush=True)
    cold = measure_cold_open(args.serial, args.rounds)

    print("\n2) Scroll 249 timeline entries (14 down + 4 up, clean start per round):", flush=True)
    scroll = measure_scroll(args.serial, args.rounds)

    deep = []
    if args.deep_scroll:
        print("\n2b) Deep comment scroll (jump to bottom, 10 up + 4 down):", flush=True)
        deep = measure_deep_scroll(args.serial, args.rounds)

    print("\n3) Warm open MYS-2293 from Inbox + RSS delta:", flush=True)
    warm = measure_warm_reopen(args.serial, args.rounds)

    summary = {
        "label": args.label,
        "versionName": version_name,
        "versionCode": version_code,
        "rounds": args.rounds,
        "cold_am_total_ms": summarize([x["am_total_time_ms"] for x in cold]),
        "cold_open_p95_ms": summarize([x["open_gfx"]["sys_p95_ms"] for x in cold]),
        "cold_open_max_frame_ms": summarize([x["open_gfx"]["hist_max_ms"] for x in cold]),
        "cold_open_over200": summarize([x["open_gfx"]["hist_over_200"] for x in cold]),
        "cold_attached_views": summarize([x["open_gfx"]["attached_views"] for x in cold]),
        "cold_js_interactive_ms": summarize([x["js_interactive_ms"] for x in cold]),
        "scroll_hist_avg_ms": summarize([x["scroll_gfx"]["hist_avg_ms"] for x in scroll]),
        "scroll_sys_p95_ms": summarize([x["scroll_gfx"]["sys_p95_ms"] for x in scroll]),
        "scroll_sys_p99_ms": summarize([x["scroll_gfx"]["sys_p99_ms"] for x in scroll]),
        "scroll_jank_pct": summarize([x["scroll_gfx"]["janky_pct"] for x in scroll]),
        "scroll_over32_pct": summarize([x["scroll_gfx"]["hist_over_32_pct"] for x in scroll]),
        "scroll_max_frame_ms": summarize([x["scroll_gfx"]["hist_max_ms"] for x in scroll]),
        "scroll_over200": summarize([x["scroll_gfx"]["hist_over_200"] for x in scroll]),
        "scroll_prof_avg_ms": summarize([x["scroll_gfx"]["profile_avg_ms"] for x in scroll]),
        "scroll_prof_p95_ms": summarize([x["scroll_gfx"]["profile_p95_ms"] for x in scroll]),
        "scroll_prof_over32_pct": summarize([x["scroll_gfx"]["profile_over_32_pct"] for x in scroll]),
        "scroll_attached_views": summarize([x["scroll_gfx"]["attached_views"] for x in scroll]),
        "scroll_rss_growth_mb": summarize([x["scroll_rss_growth_mb"] for x in scroll]),
        "deep_hist_avg_ms": summarize([x["deep_gfx"]["hist_avg_ms"] for x in deep]),
        "deep_sys_p95_ms": summarize([x["deep_gfx"]["sys_p95_ms"] for x in deep]),
        "deep_sys_p99_ms": summarize([x["deep_gfx"]["sys_p99_ms"] for x in deep]),
        "deep_jank_pct": summarize([x["deep_gfx"]["janky_pct"] for x in deep]),
        "deep_over32_pct": summarize([x["deep_gfx"]["hist_over_32_pct"] for x in deep]),
        "deep_max_frame_ms": summarize([x["deep_gfx"]["hist_max_ms"] for x in deep]),
        "deep_over200": summarize([x["deep_gfx"]["hist_over_200"] for x in deep]),
        "deep_prof_avg_ms": summarize([x["deep_gfx"]["profile_avg_ms"] for x in deep]),
        "deep_prof_p95_ms": summarize([x["deep_gfx"]["profile_p95_ms"] for x in deep]),
        "deep_prof_over32_pct": summarize([x["deep_gfx"]["profile_over_32_pct"] for x in deep]),
        "deep_attached_views": summarize([x["deep_gfx"]["attached_views"] for x in deep]),
        "deep_rss_growth_mb": summarize([x["deep_rss_growth_mb"] for x in deep]),
        "warm_hist_avg_ms": summarize([x["warm_gfx"]["hist_avg_ms"] for x in warm]),
        "warm_p95_ms": summarize([x["warm_gfx"]["sys_p95_ms"] for x in warm]),
        "warm_max_frame_ms": summarize([x["warm_gfx"]["hist_max_ms"] for x in warm]),
        "warm_over32_pct": summarize([x["warm_gfx"]["hist_over_32_pct"] for x in warm]),
        "warm_rss_delta_mb": summarize([x["rss_delta_mb"] for x in warm]),
        "warm_attached_views": summarize([x["warm_gfx"]["attached_views"] for x in warm]),
        "warm_js_interactive_ms": summarize([x["js_interactive_ms"] for x in warm]),
        "raw": {"cold": cold, "scroll": scroll, "deep": deep, "warm": warm},
    }

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)

    print("\n=== SUMMARY ===", flush=True)
    for k, v in summary.items():
        if k != "raw":
            print(f"  {k}: {v}", flush=True)


if __name__ == "__main__":
    main()
