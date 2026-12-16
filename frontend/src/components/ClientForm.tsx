import { useState } from "react";

import { ApiError } from "../lib/api";
import { useSaveClient } from "../lib/queries";
import type { Client, ClientInput } from "../lib/types";
import { useToast } from "./Toast";
import { Button, Dialog, Field, Input, Textarea } from "./ui";

export function ClientForm({
  client,
  onClose,
  onSaved,
}: {
  client?: Client;
  onClose: () => void;
  onSaved: (client: Client) => void;
}) {
  const toast = useToast();
  const save = useSaveClient();
  const [values, setValues] = useState<ClientInput>({
    name: client?.name ?? "",
    contact_name: client?.contact_name ?? "",
    email: client?.email ?? "",
    phone: client?.phone ?? "",
    notes: client?.notes ?? "",
  });
  const errors = save.error instanceof ApiError ? save.error.errors : {};
  const set = (key: keyof ClientInput) => (event: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = () =>
    save.mutate(
      { id: client?.id, body: values },
      {
        onSuccess: (saved) => {
          toast(client ? "Client updated" : `${saved.name} added`);
          onSaved(saved);
        },
      },
    );

  return (
    <Dialog
      open
      onClose={onClose}
      title={client ? "Edit client" : "New client"}
      description="Reminders are sent to the billing email address."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="client-form" loading={save.isPending}>
            {client ? "Save changes" : "Add client"}
          </Button>
        </>
      }
    >
      <form
        id="client-form"
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label="Company or client name" htmlFor="c-name" error={errors.name} className="sm:col-span-2">
          <Input id="c-name" value={values.name} onChange={set("name")} maxLength={160} required autoFocus invalid={!!errors.name} />
        </Field>
        <Field label="Billing email" htmlFor="c-email" error={errors.email} className="sm:col-span-2">
          <Input
            id="c-email"
            type="email"
            value={values.email}
            onChange={set("email")}
            maxLength={254}
            required
            placeholder="accounts@client.com"
            invalid={!!errors.email}
          />
        </Field>
        <Field label="Contact person" htmlFor="c-contact" optional error={errors.contact_name} hint="Used in the greeting">
          <Input id="c-contact" value={values.contact_name} onChange={set("contact_name")} maxLength={120} />
        </Field>
        <Field label="Phone" htmlFor="c-phone" optional error={errors.phone}>
          <Input id="c-phone" type="tel" value={values.phone} onChange={set("phone")} maxLength={40} invalid={!!errors.phone} />
        </Field>
        <Field label="Notes" htmlFor="c-notes" optional error={errors.notes} className="sm:col-span-2">
          <Textarea id="c-notes" rows={3} value={values.notes} onChange={set("notes")} maxLength={2000} />
        </Field>
        {save.error && !Object.keys(errors).length && (
          <p className="text-[13px] text-bad sm:col-span-2" role="alert">
            {save.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
