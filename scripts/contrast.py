#!/usr/bin/env python3
"""Verify the ASTRÉE MS CONSULTING brand-token contrast ratios published in DESIGN.md.

The expected values are rounded to two decimals. A token change therefore
requires a deliberate charter update instead of silently leaving stale ratios.
Only the Python standard library is used.
"""

import re
import sys

# label, foreground, background, minimum, published ratio, forbidden combination
PAIRS = [
    ("ink / surface", "#111111", "#FFFFFF", 4.5, 18.88, False),
    ("ink / surface-soft", "#111111", "#F7F5FC", 4.5, 17.46, False),
    ("text-secondary / surface", "#625B70", "#FFFFFF", 4.5, 6.46, False),
    ("text-secondary / surface-soft", "#625B70", "#F7F5FC", 4.5, 5.98, False),
    ("brand-primary / surface (links)", "#451DC7", "#FFFFFF", 4.5, 9.32, False),
    ("brand-primary / surface-soft", "#451DC7", "#F7F5FC", 4.5, 8.62, False),
    ("white / brand-primary (actions)", "#FFFFFF", "#451DC7", 4.5, 9.32, False),
    ("white / brand-deep", "#FFFFFF", "#360058", 4.5, 16.18, False),
    ("brand-accent / brand-deep (graphic)", "#04F06A", "#360058", 3.0, 10.54, False),
    ("brand-accent / surface", "#04F06A", "#FFFFFF", 3.0, 1.54, True),
    ("brand-primary / brand-deep", "#451DC7", "#360058", 3.0, 1.74, True),
]


def luminance(color: str) -> float:
    if not re.fullmatch(r"#[0-9A-Fa-f]{6}", color):
        raise ValueError(f"invalid six-digit hex colour: {color}")
    channels = [int(color[index : index + 2], 16) / 255 for index in (1, 3, 5)]
    linear = [
        channel / 12.92
        if channel <= 0.04045
        else ((channel + 0.055) / 1.055) ** 2.4
        for channel in channels
    ]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast_ratio(foreground: str, background: str) -> float:
    lighter, darker = sorted(
        (luminance(foreground), luminance(background)), reverse=True
    )
    return (lighter + 0.05) / (darker + 0.05)


def main() -> int:
    failed = False
    for label, foreground, background, minimum, expected, forbidden in PAIRS:
        ratio = contrast_ratio(foreground, background)
        published_match = f"{ratio:.2f}" == f"{expected:.2f}"
        threshold_match = ratio >= minimum
        ok = published_match and (not threshold_match if forbidden else threshold_match)
        failed |= not ok
        if forbidden:
            status = "FORBIDDEN" if ok else "BAD"
            requirement = f"below {minimum:.2f}:1; combination prohibited"
        else:
            status = "OK" if ok else "BAD"
            requirement = f"minimum {minimum:.2f}:1"
        print(
            f"{status:9} {ratio:5.2f}:1  {label} "
            f"({requirement}; DESIGN.md {expected:.2f}:1)"
        )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
