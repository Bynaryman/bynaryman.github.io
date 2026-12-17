---
layout: page
title: OPC · C programming
permalink: /courses/opc/
description: Dynamic memory allocation, structures and linked lists in C.
nav: false
search: true
---

L3 Informatique · Informatique and Défi tracks · ISTIC · University of Rennes · 2026–2027

**Course coordinator: Louis Ledoux.** Lectures (CM), tutorials (TD), practical sessions (TP), course materials, exam design and marking, and coordination of disability-related study and exam accommodations (PAEH).

**Outils et programmation en C (OPC)** covers Linux, shell scripting, C programming, pointers, dynamic memory, data structures, compilation and debugging.
[Official L3 programme](https://istic.univ-rennes.fr/licence-informatique-parcours-informatique) · [OPC syllabus](https://istic.univ-rennes.fr/sites/istic.univ-rennes.fr/files/medias/files/UE%20-Outils%20et%20programmation%20en%20C.pdf).

{% include opc_lectures.liquid %}

[C examples]({{ '/courses/opc/examples/' | relative_url }}) · [Download course]({{ '/assets/courses/opc/2026-2027/opc-course.zip' | relative_url }}) · [Allocation quiz]({{ '/assets/courses/opc/2026-2027/assets/cm7-quiz.pdf' | relative_url }})

Print layouts use **A4 landscape**, with **columns × rows**. Print one PDF page per sheet.

## Run the examples {#run-examples}

Requires GCC, Make and Valgrind on Linux or WSL. Open the slides in Firefox and the C files in Vim.

```sh
unzip opc-course.zip
cd opc-course
firefox cours/_output/01-allocation.html
cd demos/allocation
vim 01-copy-alias.c
make run FILE=01-copy-alias.c
```

The allocation examples are numbered **01–18**. Files 11 and 12 are optional. The [example index]({{ '/courses/opc/examples/' | relative_url }}) gives the order and commands.

```sh
vim 08-dangling.c
make valgrind FILE=08-dangling.c  # Enter 4; inspect the invalid reads
```

Files 01–04 develop a string copy, fixing a missing byte and a leak. File 05 introduces integers. Files 06–09 each introduce one fault into `05-integers.c`; repair and rerun each before continuing.

Linked-list checkpoints are in `demos/linked-lists/`. Start with `00-empty.c` and follow the lecture; the final section includes four review questions.
