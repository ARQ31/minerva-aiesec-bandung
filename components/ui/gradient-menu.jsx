"use client";

import React from 'react';
import Link from 'next/link';

export default function GradientMenu({ items = [], className = '' }) {
  return (
    <div className={`flex justify-center items-center ${className}`}>
      <ul className="gradient-menu-list">
        {items.map(({ title, icon, gradientFrom, gradientTo, onClick, href }, idx) => {
          const content = (
            <>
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
            </>
          );

          return (
            <li
              key={idx}
              style={{
                '--gradient-from': gradientFrom,
                '--gradient-to': gradientTo
              }}
              className="gradient-menu-item"
            >
              {href ? (
                <Link
                  href={href}
                  onClick={onClick}
                  className="gradient-menu-trigger"
                  aria-label={title}
                  title={title}
                >
                  {content}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={onClick}
                  className="gradient-menu-trigger"
                  aria-label={title}
                  title={title}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
