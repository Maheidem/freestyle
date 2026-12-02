// 25 dictations in English, Portuguese and Spanish over the last 5 days.
import { LLM, VOICE, withDb } from "./common.mts";

const TEXTS: Record<string, string[]> = {
  en: [
    "Remind me to send the slides to Morgan before the review.",
    "The build on the staging box is green again.",
    "Let us move the design sync to Thursday at three.",
    "Please add the new pricing table to the landing page.",
    "I fixed the typo in the onboarding email.",
    "Can you check why the export button is disabled?",
    "Ship the hotfix after the smoke tests pass.",
    "The customer asked for a CSV export of the reports.",
    "Book a room for the quarterly planning session.",
    "Draft a short reply thanking them for the feedback.",
  ],
  pt: [
    "Amanhã a gente revisa o contrato com o fornecedor.",
    "Preciso confirmar o horário da reunião com a Beatriz.",
    "O relatório de vendas ficou pronto hoje cedo.",
    "Vamos testar a nova versão no celular antes de publicar.",
    "Manda a planilha atualizada para o time financeiro.",
    "Lembrar de renovar o domínio até sexta-feira.",
    "A apresentação ficou ótima, só falta revisar os gráficos.",
    "Marquei o dentista para a próxima terça às dez.",
  ],
  es: [
    "Mañana enviamos la propuesta al cliente de Madrid.",
    "Hay que revisar los permisos del nuevo usuario.",
    "La reunión con Lucía se movió al jueves.",
    "Recuerda actualizar la documentación de la API.",
    "El pedido llega el lunes por la mañana.",
    "Necesito el resumen de la llamada de ayer.",
    "Probamos la versión nueva y funciona bien.",
  ],
};

export function seed(dbPath: string): void {
  withDb(dbPath, (db) => {
    const insert = db.prepare(
      `INSERT INTO transcription_history
         (raw_text, cleaned_text, voice_provider, voice_model, llm_provider,
          llm_model, duration_ms, audio_duration_ms, input_tokens,
          output_tokens, cost_usd, language, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 120, 24, 0, ?,
               datetime('now', ?, ?))`,
    );
    const rows = Object.entries(TEXTS).flatMap(([lang, texts]) =>
      texts.map((text) => [lang, text] as const),
    );
    rows.forEach(([lang, text], i) => {
      const raw = text.toLowerCase().replace(/[.,!?]/g, "");
      const audio = 1800 + ((i * 397) % 4000);
      insert.run(
        raw,
        text,
        VOICE[0],
        VOICE[1],
        LLM[0],
        LLM[1],
        audio + 300,
        audio,
        lang,
        `-${i % 5} days`,
        `-${1 + ((i * 7) % 9)} hours`,
      );
    });
  });
}
