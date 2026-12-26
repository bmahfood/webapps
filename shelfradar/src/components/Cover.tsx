"use client";

import { useState } from "react";

export function Cover({
  title,
  author,
  urls,
}: {
  title: string;
  author: string;
  urls: string[];
}) {
  const [index, setIndex] = useState(0);
  const src = urls[index];
  if (!src) {
    return (
      <div className="flex h-[132px] w-[92px] shrink-0 flex-col justify-between rounded-xl bg-[#2f4a3c] p-2.5 text-[#f7f1e6] shadow-sm">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#d7c7a8] line-clamp-2">{author}</span>
        <span className="serif text-[13px] leading-snug line-clamp-4">{title}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={92}
      height={132}
      className="h-[132px] w-[92px] shrink-0 rounded-xl border border-[#e4d8c6] object-cover shadow-sm bg-[#efe6d8]"
      onError={() => setIndex((value) => value + 1)}
    />
  );
}
