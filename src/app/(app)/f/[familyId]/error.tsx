"use client";

export default function FamilyError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="empty" role="alert">
      <h2>Não foi possível carregar estes dados</h2>
      <p className="muted">Pode ser a conexão com a internet. Nada foi alterado.</p>
      <button className="btn" onClick={reset}>Tentar de novo</button>
    </div>
  );
}
