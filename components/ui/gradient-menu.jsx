"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
export default function GradientMenu({ items = [], className = '' }) {
  const router = useRouter();

  return (
    <div className={`flex justify-center items-center ${className}`}>
      <ul className="gradient-menu-list">
        {items.map(({ title, icon, gradientFrom, gradientTo, onClick, href }, idx) => {
          const handleClick = (e) => {
            if (onClick) onClick(e);
            if (href) {
              router.push(href);
            }
          };

          return (
            <li
              key={idx}
              style={{
                '--gradient-from': gradientFrom,
                '--gradient-to': gradientTo
              }}
              onClick={handleClick}
              className="gradient-menu-item"
              role="button"
              tabIndex={0}
              aria-label={title}
              title={title}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  handleClick(e);
                }
              }}
            >
              {/* Gradient background on hover */}
              <span className="gradient-bg-layer" />

              {/* Icon */}
              <span className="gradient-icon-wrapper">
                <span className="gradient-icon">{icon}</span>
              </span>

              {/* Title (Ensuring strictly NO text outline) */}
              <span className="gradient-title">
                {title}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
