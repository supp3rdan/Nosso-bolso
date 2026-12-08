import { NewPasswordForm } from "@/components/auth-forms";

export const metadata = { title: "Nova senha" };

// Protegida pelo proxy: só chega aqui quem abriu o link de recuperação (sessão ativa).
export default function Page() {
  return (
    <>
      <h1>Criar nova senha</h1>
      <NewPasswordForm />
    </>
  );
}
