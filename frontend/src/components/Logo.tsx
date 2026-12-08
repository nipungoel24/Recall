import React from "react";
import Image from "next/image";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";
import { VisuallyHidden } from "./ui/visually-hidden";
import { About } from "./About";

interface LogoProps {
    isCollapsed: boolean;
}

const Logo = React.forwardRef<HTMLButtonElement, LogoProps>(({ isCollapsed }, ref) => {
  return (
    <Dialog aria-describedby={undefined}>
      {isCollapsed ? (
        <DialogTrigger asChild>
          <button
            ref={ref}
            type="button"
            aria-label="About Recall"
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors duration-100 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
          >
            <Image
              src="/logo-collapsed.png"
              alt=""
              width={26}
              height={26}
              className="rounded-md shadow-sm"
            />
          </button>
        </DialogTrigger>
      ) : (
        <DialogTrigger asChild>
          <button
            ref={ref}
            type="button"
            aria-label="About Recall"
            /* Clean icon + semibold wordmark without a boxy wireframe border:
               reads as native desktop brand identity rather than a bordered button. */
            className="flex h-9 items-center gap-2.5 rounded-lg px-2 text-foreground transition-colors duration-100 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
          >
            <Image
              src="/logo-collapsed.png"
              alt=""
              width={24}
              height={24}
              className="h-6 w-6 shrink-0 rounded-md shadow-sm"
            />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-foreground">
              Recall
            </span>
          </button>
        </DialogTrigger>
      )}
      <DialogContent>
        <VisuallyHidden>
          <DialogTitle>About Recall</DialogTitle>
        </VisuallyHidden>
        <About />
      </DialogContent>
    </Dialog>
  );
});

Logo.displayName = "Logo";

export default Logo;