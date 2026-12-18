#!/usr/bin/env python3
"""
TapeBank DeWEB SiteRegistry Packer (Python 3 stdlib only).

Reads a built static directory (default: ./dist), computes SHA-256 digests,
infers MIME content types, and splits each file into 24,000-byte chunks
matching TapeOut SiteRegistry (putFile + appendChunk, TapeKit SPEC Appendix B.5).

Usage:
    python scripts/deweb_pack.py dist
"""

from __future__ import annotations

import hashlib
import json
import mimetypes
import sys
from pathlib import Path

CHUNK_LIMIT = 24_000  # Max bytes per SiteRegistry putFile / appendChunk call

EXTRA_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".woff2": "font/woff2",
}


def guess_content_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in EXTRA_MIME_TYPES:
        return EXTRA_MIME_TYPES[ext]
    guessed, _ = mimetypes.guess_type(str(path))
    return guessed or "application/octet-stream"


def pack_directory(dist_dir: Path) -> dict:
    if not dist_dir.is_dir():
        raise SystemExit(f"Error: directory not found: {dist_dir}")

    files_manifest = []
    total_bytes = 0
    total_txs = 0

    for file_path in sorted(dist_dir.rglob("*")):
        if not file_path.is_file():
            continue
        rel = "/" + file_path.relative_to(dist_dir).as_posix()
        data = file_path.read_bytes()
        sha256_hex = "0x" + hashlib.sha256(data).hexdigest()
        content_type = guess_content_type(file_path)

        chunks = [
            data[i : i + CHUNK_LIMIT]
            for i in range(0, max(len(data), 1), CHUNK_LIMIT)
        ]
        chunk_count = len(chunks)
        total_bytes += len(data)
        total_txs += chunk_count

        files_manifest.append(
            {
                "path": rel,
                "size": len(data),
                "contentType": content_type,
                "sha256Hash": sha256_hex,
                "chunkCount": chunk_count,
                "calls": [
                    {
                        "method": "putFile" if idx == 0 else "appendChunk",
                        "chunkIndex": idx,
                        "byteLength": len(chunk),
                    }
                    for idx, chunk in enumerate(chunks)
                ],
            }
        )

    return {
        "schema": "tapeout-deweb-manifest-v1",
        "chunkLimitBytes": CHUNK_LIMIT,
        "fallbackPath": "/index.html",
        "siteRegistry": {
            "bnb": "0xd006ffdd5Ae313B17729621A00999cD3C71CE5e6",
            "xlayer": "0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6",
            "base": "0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6",
        },
        "summary": {
            "fileCount": len(files_manifest),
            "totalBytes": total_bytes,
            "totalKb": round(total_bytes / 1024, 2),
            "estimatedWriteTxs": total_txs + 1,  # +1 for setFallback("/index.html")
        },
        "files": files_manifest,
    }


def main() -> None:
    target = Path(sys.argv[1] if len(sys.argv) > 1 else "dist")
    manifest = pack_directory(target)
    out_file = target.parent / "deweb-manifest.json"
    out_file.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    s = manifest["summary"]
    print(f"Packed {s['fileCount']} files ({s['totalKb']} KB) -> {out_file.name}")
    print(f"Estimated SiteRegistry txs (24 KB chunks + setFallback): {s['estimatedWriteTxs']}")
    for f in manifest["files"]:
        print(f"  {f['path']:35} {f['size']:8} B  ({f['chunkCount']} chunk(s))  {f['sha256Hash'][:18]}...")


if __name__ == "__main__":
    main()
