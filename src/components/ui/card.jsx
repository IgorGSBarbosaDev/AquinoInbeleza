import { forwardRef } from "react";

const joinClasses = (...classes) => classes.filter(Boolean).join(" ");

const Card = forwardRef(function Card({ className, size = "default", ...props }, ref) {
  return <div ref={ref} data-slot="card" data-size={size} className={joinClasses("aq-shadcn-card", className)} {...props} />;
});

const CardHeader = forwardRef(function CardHeader({ className, ...props }, ref) {
  return <div ref={ref} data-slot="card-header" className={joinClasses("aq-shadcn-card-header", className)} {...props} />;
});

const CardTitle = forwardRef(function CardTitle({ className, ...props }, ref) {
  return <h3 ref={ref} data-slot="card-title" className={joinClasses("aq-shadcn-card-title", className)} {...props} />;
});

const CardDescription = forwardRef(function CardDescription({ className, ...props }, ref) {
  return <p ref={ref} data-slot="card-description" className={joinClasses("aq-shadcn-card-description", className)} {...props} />;
});

const CardAction = forwardRef(function CardAction({ className, ...props }, ref) {
  return <div ref={ref} data-slot="card-action" className={joinClasses("aq-shadcn-card-action", className)} {...props} />;
});

const CardContent = forwardRef(function CardContent({ className, ...props }, ref) {
  return <div ref={ref} data-slot="card-content" className={joinClasses("aq-shadcn-card-content", className)} {...props} />;
});

export { Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent };
