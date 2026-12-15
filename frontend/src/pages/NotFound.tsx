import { Compass } from "lucide-react";
import { useNavigate } from "react-router";

import { Button, Card, EmptyState } from "../components/ui";

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Card>
      <EmptyState
        icon={<Compass className="size-5" />}
        title="Page not found"
        action={<Button onClick={() => navigate("/")}>Go to the dashboard</Button>}
      >
        The page you were looking for doesn't exist or was moved.
      </EmptyState>
    </Card>
  );
}
