'use client';

import React from 'react';
import { usePathname } from 'next/navigation';

export default function RouteTransitionShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="flex-1 bb-route-enter">
      {children}
    </div>
  );
}
