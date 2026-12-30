/** Equipas que a fonte do ao vivo e das tabelas chama por outro nome. A chave é o nome que a app usa. */
const ALSO: Record<string, readonly string[]> = {
  "Raja Casablanca": ["Raja Club Athletic", "Raja CA", "Raja"], "Wydad AC": ["Wydad Casablanca", "Wydad Athletic Club"], "IR Tanger": ["Ittihad Tanger", "Ittihad Riadi Tanger", "IRT Tanger"], "Widad Temara": ["Wydad Temara", "Wydad de Temara"],
  "Union Touarga": ["UTS Union Touarga Sport Rabat"], "Renaissance Zemamra": ["Renaissance Zmamra"],
  "National Bank Egypt": ["National Bank of Egypt", "National Bank", "NBE"], "Arab Contractors": ["El Mokawloon El Arab"], "Abu Qir Semad": ["Abou Qir Fertilizers"],
  "Al Khalidiyah": ["Al Khaldiya", "Khaldiya", "Al Khalidiya"], "United FC": ["Dubai United"], Khorfakkan: ["Khor Fakkan"],
  "Al Arabi Irbid": ["Al-Arabi(JOR)"], "Al Hussein": ["Al-Hussein SC (Irbid)"],
};
/** O nome da app primeiro e depois os outros por que a equipa é conhecida. */
export const namesOf = (name: string): readonly string[] => (Object.hasOwn(ALSO, name) ? [name, ...ALSO[name]] : [name]);
