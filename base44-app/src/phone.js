// Telefone brasileiro: (XX) XXXXX-XXXX, 11 dígitos, nada mais nada menos.
// A máscara apaga qualquer letra ou símbolo digitado/colado e corta o
// excesso; o servidor continua validando o formato final.
export function phoneDigits(value) {
  let d = String(value || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d.slice(0, 11);
}
export function maskPhone(value) {
  const d = phoneDigits(value);
  if (!d) return '';
  if (d.length === 1) return `(${d}`;
  if (d.length === 2) return `(${d})`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length === 7) return `(${d.slice(0, 2)}) ${d.slice(2)}-`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
// Exibição do telefone gravado (+55DDDXXXXXXXXX) no formato brasileiro.
export function formatPhone(value) {
  const d = phoneDigits(value);
  return d.length === 11 ? maskPhone(d) : String(value || '');
}
export function attachPhoneMask(input, onChange) {
  if (!input) return;
  input.addEventListener('input', event => {
    let digits = phoneDigits(input.value);
    // Apagar sobre o separador (')' ou '-') apaga também o dígito anterior,
    // senão a máscara recoloca o separador e o apagar parece travado.
    if (event.inputType === 'deleteContentBackward' && /[)\- ]$/.test(input.value) && digits) {
      digits = digits.slice(0, -1);
    }
    input.value = maskPhone(digits);
    if (onChange) onChange(input.value);
  });
}
