"use client"

import { CircleCheckIcon, OctagonXIcon } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = (props: ToasterProps) => (
  <Sonner
    icons={{
      success: <CircleCheckIcon className="size-4" />,
      error: <OctagonXIcon className="size-4" />,
    }}
    style={
      {
        "--normal-bg": "var(--color-primary)",
        "--normal-text": "var(--color-primary-foreground)",
        "--normal-border": "var(--color-primary)",
        "--border-radius": "1rem",
      } as React.CSSProperties
    }
    {...props}
  />
)

export { Toaster }
