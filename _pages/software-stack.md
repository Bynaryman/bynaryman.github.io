---
layout: page
title: Software stack
permalink: /software-stack/
nav: false
description: From a model or numerical kernel to a placed and routed circuit.
---

## Compilation flow

Kernel or model → MLIR transformations → arithmetic generation → CIRCT / RTL → physical implementation → evaluation.

## Components

### Models and kernels

- [MLModelMLIRGEN](/projects/mlmodelmlirgen/): exports model artifacts from PyTorch to MLIR.
- Faust programs and tensor kernels for DSP and AI workloads.

### Arithmetic-aware compilation

- [Emeraude-MLIR](/projects/emeraude-mlir/): custom dialects and lowering passes.
- HAriCo and FloPoCo for generating explicit arithmetic datapaths.

### HDL interoperability

- [VH2V](/projects/vh2v/): VHDL-to-Verilog bridge for open-source flows.

### Physical implementation and campaign orchestration

- [SUF](/projects/suf/): reproducible campaign orchestration over open EDA flows.
- [OpenROAD placement experiments](/projects/gpl/): placement-centric experiments and visualization.

### Layout post-processing and communication

- [gdsiistl](/projects/gdsiistl/): GDSII-to-STL conversion.
- [Codez](/projects/codez/): annotated code figures for talks and posters.

## Evaluation

Generated circuits are evaluated with physical design tools to test arithmetic and compiler cost models.
