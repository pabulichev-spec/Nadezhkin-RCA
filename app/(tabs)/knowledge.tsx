import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";

const articles = [
  { category: "Методика", title: "Факт не равен причине", text: "Сначала фиксируйте наблюдение, режим, измерение и действие оператора. Интерпретация должна быть отдельной проверяемой гипотезой.", icon: "fact-check" as const },
  { category: "Насосы", title: "Кавитация и падение подачи", text: "Проверьте NPSH, давление на всасывании, температуру, засорение, подсос воздуха и соответствие рабочей точки характеристике насоса.", icon: "waves" as const },
  { category: "Компрессоры", title: "Потеря производительности компрессора", text: "Сопоставьте давление всасывания и нагнетания, степень сжатия, температуру газа, состояние клапанов или винтового блока и работу охлаждения.", icon: "air" as const },
  { category: "Центрифуги", title: "Вибрация и разбалансировка", text: "Зафиксируйте скорость вращения, загрузку, состояние подшипников, балансировку ротора, крепление и изменение вибрации во времени.", icon: "sync" as const },
  { category: "Электродвигатели", title: "Нагрев и токовая асимметрия", text: "Проверяйте фазные токи и напряжения, нагрузку, сопротивление изоляции, охлаждение, подшипники и настройки частотного преобразователя.", icon: "bolt" as const },
  { category: "Статика", title: "Перепад давления в аппарате", text: "Разделяйте загрязнение, изменение расхода, неверный режим и повреждение внутренних устройств. Сравнивайте вход, выход и историю до отказа.", icon: "business" as const },
  { category: "Доказательства", title: "Как связывать факты с анализом", text: "Каждая фотография, видеокадр, заметка и измерение должны подтверждать или опровергать конкретную гипотезу, задачу или узел дерева причин.", icon: "link" as const },
  { category: "Дерево причин", title: "Структура причин", text: "Разделяйте отказ, симптом, механизм, непосредственную причину и системную первопричину. Не останавливайтесь на повреждённой детали.", icon: "account-tree" as const },
  { category: "SMART", title: "Мероприятие должно менять систему", text: "S — действие, M — KPI, A — выполнимость, R — связь с причиной, T — срок. Формулировка «провести инструктаж» без проверки эффекта недостаточна.", icon: "task-alt" as const },
  { category: "Эффективность", title: "До и после", text: "Сравнивайте исходное, целевое и фактическое значение в одной единице измерения. Закрывайте действие только после объективной проверки результата.", icon: "trending-up" as const },
];

export default function KnowledgeScreen() {
  const colors = useColors();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Все");
  const categories = ["Все", ...Array.from(new Set(articles.map((item) => item.category)))];
  const filtered = useMemo(() => articles.filter((item) => (category === "Все" || item.category === category) && `${item.title} ${item.text} ${item.category}`.toLocaleLowerCase("ru-RU").includes(query.toLocaleLowerCase("ru-RU"))), [category, query]);

  return <ScreenContainer containerClassName="bg-background" edges={["top", "left", "right"]}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={[styles.topbar, { borderBottomColor: colors.border }]}><Text style={[styles.topbarTitle, { color: colors.foreground }]}>База знаний</Text><MaterialIcons name="menu-book" size={22} color={colors.primary} /></View>
      <Text style={[styles.eyebrow, { color: colors.primary }]}>НАДЁЖКИН · ИНЖЕНЕРНЫЕ ЗНАНИЯ</Text>
      <Text style={[styles.title, { color: colors.foreground }]}>База знаний</Text>
      <Text style={[styles.subtitle, { color: colors.muted }]}>Подсказки для расследований по насосам, динамическому и статическому оборудованию.</Text>
      <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}><MaterialIcons name="search" size={20} color={colors.muted} /><TextInput value={query} onChangeText={setQuery} placeholder="Поиск по базе знаний" placeholderTextColor={colors.muted} style={[styles.input, { color: colors.foreground }]} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>{categories.map((item) => <Pressable key={item} onPress={() => setCategory(item)} style={[styles.chip, { backgroundColor: category === item ? colors.primary : colors.surface, borderColor: category === item ? colors.primary : colors.border }]}><Text style={{ color: category === item ? "#fff" : colors.foreground, fontWeight: "800", fontSize: 12 }}>{item}</Text></Pressable>)}</ScrollView>
      <Text style={[styles.resultCount, { color: colors.muted }]}>{filtered.length} материалов</Text>
      {filtered.map((item) => <View key={item.title} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}><View style={styles.cardHeader}><View style={[styles.iconBox, { backgroundColor: `${colors.primary}22` }]}><MaterialIcons name={item.icon} size={20} color={colors.primary} /></View><Text style={[styles.category, { color: colors.primary }]}>{item.category.toUpperCase()}</Text></View><Text style={[styles.cardTitle, { color: colors.foreground }]}>{item.title}</Text><Text style={[styles.cardText, { color: colors.muted }]}>{item.text}</Text></View>)}
      {!filtered.length && <View style={[styles.empty, { borderColor: colors.border, backgroundColor: colors.surface }]}><MaterialIcons name="search-off" size={23} color={colors.muted} /><Text style={{ color: colors.muted }}>По запросу ничего не найдено.</Text></View>}
    </ScrollView>
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 11, paddingBottom: 34 },
  topbar: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 },
  topbarTitle: { fontSize: 16, fontWeight: "900" },
  eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },
  title: { fontSize: 29, fontWeight: "900", marginTop: 2 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 4 },
  searchBox: { minHeight: 48, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, fontSize: 14, paddingVertical: 0 },
  chip: { paddingHorizontal: 13, paddingVertical: 9, borderWidth: 1, borderRadius: 20, marginRight: 7 },
  resultCount: { fontSize: 11, fontWeight: "700" },
  card: { borderWidth: 1, borderRadius: 17, padding: 16, marginBottom: 1 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  iconBox: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  category: { fontSize: 10, fontWeight: "900", letterSpacing: 1 },
  cardTitle: { fontSize: 17, fontWeight: "800", marginTop: 9 },
  cardText: { fontSize: 13, lineHeight: 20, marginTop: 7 },
  empty: { minHeight: 90, borderWidth: 1, borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 8 },
});
