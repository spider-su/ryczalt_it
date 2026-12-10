package com.smartbox.investory.ui;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

@Controller
public class RyczaltItSeoController {
  private final ObjectMapper objectMapper;
  private final String publicBaseUrl;

  public RyczaltItSeoController(
      ObjectMapper objectMapper,
      @Value("${ryczalt.landing.public-base-url:}") String publicBaseUrl) {
    this.objectMapper = objectMapper;
    this.publicBaseUrl = safePublicBaseUrl(publicBaseUrl);
  }

  @GetMapping("/ryczalt-it")
  public String ryczaltItLanding(Model model) {
    String canonicalUrl = publicBaseUrl.isBlank() ? "" : publicBaseUrl + "/ryczalt-it";
    model.addAttribute("canonicalUrl", canonicalUrl);
    model.addAttribute("structuredData", structuredData(canonicalUrl));
    return "ryczalt-it";
  }

  private String structuredData(String canonicalUrl) {
    Map<String, Object> application = new LinkedHashMap<>();
    application.put("@context", "https://schema.org");
    application.put("@type", "SoftwareApplication");
    application.put("name", "Ryczałt IT");
    application.put("applicationCategory", "FinanceApplication");
    application.put("operatingSystem", "Android");
    application.put(
        "description",
        "Mobilny asystent faktur KSeF i szacunków podatków dla JDG na ryczałcie 12%.");
    if (!canonicalUrl.isBlank()) application.put("url", canonicalUrl);

    List<Map<String, Object>> questions = List.of(
        faq("Czy każdy programista może stosować ryczałt 12%?", "Nie. Stawka zależy od faktycznie wykonywanych usług, a prawo do ryczałtu od spełnienia warunków ustawowych. Praca dla obecnego lub byłego pracodawcy może ograniczać to prawo."),
        faq("Czy B2B zawsze się opłaca?", "Nie. Porównaj także płatny urlop, ochronę pracowniczą, ryzyko kontraktu, świadczenia i koszty działalności."),
        faq("Czy aplikacja zastępuje księgową?", "Nie. Pokazuje szacunki i podpowiedzi, nie składa deklaracji i nie gwarantuje prawidłowości indywidualnego rozliczenia."),
        faq("Jak wypróbować aplikację Ryczałt IT?", "Dołącz do grupy Smart Box Beta Testers i zgłoś udział w zamkniętych testach Google Play. Szczegóły znajdziesz w instrukcji instalacji."),
        faq("Czy potrzebuję konta do kalkulatora?", "Nie. Kalkulator działa w przeglądarce. Nie wysyła kwot do serwera; udostępniony link zawiera dane scenariusza."));
    Map<String, Object> faqPage = new LinkedHashMap<>();
    faqPage.put("@context", "https://schema.org");
    faqPage.put("@type", "FAQPage");
    faqPage.put("mainEntity", questions);
    try {
      return objectMapper.writeValueAsString(List.of(application, faqPage));
    } catch (JacksonException exception) {
      throw new IllegalStateException("Could not serialize Ryczałt IT landing structured data", exception);
    }
  }

  private static Map<String, Object> faq(String question, String answer) {
    return Map.of(
        "@type", "Question",
        "name", question,
        "acceptedAnswer", Map.of("@type", "Answer", "text", answer));
  }

  private static String safePublicBaseUrl(String value) {
    if (value == null || value.isBlank()) return "";
    String candidate = value.trim().replaceAll("/+$", "");
    try {
      URI uri = URI.create(candidate);
      String host = uri.getHost();
      if (!"https".equalsIgnoreCase(uri.getScheme())
          || host == null
          || host.equalsIgnoreCase("localhost")
          || host.equals("127.0.0.1")
          || host.equals("0.0.0.0")
          || uri.getUserInfo() != null
          || uri.getQuery() != null
          || uri.getFragment() != null) return "";
      return candidate;
    } catch (IllegalArgumentException exception) {
      return "";
    }
  }
}
