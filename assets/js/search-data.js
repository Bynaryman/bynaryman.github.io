---
layout: null
sitemap: false
---
{% comment %}
  Only index navigation pages, explicitly opted-in pages and published documents.
  Never walk static files, which include standalone and unlisted applications.
{% endcomment %}
const searchItems = [
  {% assign sorted_pages = site.pages | sort: 'nav_order' %}
  {% for p in sorted_pages %}
    {% if p.autogen or p.search == false or p.sitemap == false %}{% continue %}{% endif %}
    {% unless p.nav or p.search or p.permalink == '/' %}{% continue %}{% endunless %}
    {% if p.dropdown %}
      {% for child in p.children %}
        {% unless child.title == 'divider' or child.search == false or child.sitemap == false %}
          { title: {{ child.title | jsonify }}, section: "Navigation", url: {{ child.permalink | relative_url | jsonify }} },
        {% endunless %}
      {% endfor %}
    {% else %}
      {% assign url = p.url %}
      {% if p.permalink contains '/blog/' %}{% assign url = '/blog/' %}{% endif %}
      { title: {{ p.title | jsonify }}, section: "Navigation", url: {{ url | relative_url | jsonify }},
        description: {{ p.description | strip_html | strip_newlines | jsonify }} },
    {% endif %}
  {% endfor %}
  {% for collection in site.collections %}
    {% unless collection.output %}{% continue %}{% endunless %}
    {% assign items = collection.docs %}
    {% if collection.label == 'posts' %}{% assign items = site.posts %}{% endif %}
    {% for item in items %}
      {% if item.inline or item.search == false or item.sitemap == false %}{% continue %}{% endif %}
      { title: {{ item.title | jsonify }}, section: {{ collection.label | capitalize | jsonify }},
        url: {{ item.url | relative_url | jsonify }}, tags: {{ item.tags | join: ' ' | jsonify }},
        description: {{ item.description | strip_html | strip_newlines | jsonify }} },
    {% endfor %}
  {% endfor %}
  {% for paper in site.data.publication_search %}
    { title: {{ paper.title | jsonify }}, description: {{ paper.authors | jsonify }}, section: "Publications",
      url: {{ '/publications/#' | append: paper.key | relative_url | jsonify }} },
  {% endfor %}
];
