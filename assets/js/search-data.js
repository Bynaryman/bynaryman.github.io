
const searchItems = [
  
  
    
    
    
    
    
      
      
      { title: "About", section: "Navigation", url: "/",
        description: "" },
    
  
    
    
    
    
    
    
    
    
    
    
      
      
      { title: "NUnix · Unix and Bash", section: "Navigation", url: "/courses/nunix/",
        description: "Unix commands, files, permissions, processes, pipes and Bash scripting." },
    
  
    
    
    
      
      
      { title: "OPC · C examples", section: "Navigation", url: "/courses/opc/examples/",
        description: "C files in lecture order." },
    
  
    
    
    
      
      
      { title: "OPC · C programming", section: "Navigation", url: "/courses/opc/",
        description: "Dynamic memory allocation, structures and linked lists in C." },
    
  
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
      
      
      { title: "Blog", section: "Navigation", url: "/blog/",
        description: "" },
    
  
    
    
    
    
    
      
      
      { title: "Publications", section: "Navigation", url: "/publications/",
        description: "Journal articles, conference papers, theses, posters, and talks, newest first in each section." },
    
  
    
    
    
      
      
      { title: "Projects", section: "Navigation", url: "/projects/",
        description: "Research software, hardware designs, and audiovisual projects." },
    
  
    
    
    
      
      
      { title: "Apps", section: "Navigation", url: "/apps/",
        description: "Instruments and creative tools by Binaryman / Louis Ledoux." },
    
  
    
    
    
      
      
      { title: "Repositories", section: "Navigation", url: "/repositories/",
        description: "Research software, source repositories, and upstream contributions." },
    
  
    
    
    
      
      
      { title: "CV", section: "Navigation", url: "/cv/",
        description: "Academic appointments, teaching, publications, and software." },
    
  
    
    
    
      
      
      { title: "Research", section: "Navigation", url: "/research/",
        description: "Computer arithmetic, compilation, and physical implementation." },
    
  
    
    
    
      
      
      { title: "Courses", section: "Navigation", url: "/courses/",
        description: "Teaching material, slide decks, and hands-on exercises." },
    
  
  
    
    
    
    
    
      
      { title: "Eurorack Power Boards", section: "Posts",
        url: "/blog/2026/eurorack-power-boards/", tags: "eurorack electronics pcb diy",
        description: "Low-noise supply cards and power distribution for my modular rack." },
    
      
      { title: "ARITH 2026: CIRCT Tutorial and Mathematical Intent on Silicon", section: "Posts",
        url: "/blog/2026/arith-2026-circt-tutorial-demo/", tags: "arith mlir circt openroad tutorial demo arithmetic",
        description: "A short report from ARITH 2026, where I co-ran a CIRCT tutorial with Sam Coward and demoed Emeraude-MLIR, HAriCo, and OpenROAD." },
    
      
      { title: "604: Goa Day", section: "Posts",
        url: "/blog/2026/goa-day/", tags: "goa music oscilloscope",
        description: "604 and GOA drawn on an oscilloscope in X–Y mode." },
    
      
      { title: "My Latest Tiny Tapeout Makes MLIR Arithmetic Visible in Silicon", section: "Posts",
        url: "/blog/2026/ttsky26a-mlir-tinytapeout/", tags: "tinytapeout mlir circt flopoco floating-point silicon",
        description: "A 2×2 Tiny Tapeout design built from an MLIR loop, carrying a generated floating-point accumulation core down to open silicon." },
    
      
      { title: "I Won the Tiny Tapeout Sticker Competition!", section: "Posts",
        url: "/blog/2025/tinytapeout-sticker-competition-win/", tags: "tinytapeout stickers gds blender raytracing touchdesigner",
        description: "The sticker set built from my GDS-to-raytrace pipeline took first place and earned a free tapeout on the next Tiny Tapeout shuttle." },
    
      
      { title: "’90s Retro Ray Tracing of SKY130HD Cells with Bryce", section: "Posts",
        url: "/blog/2024/bryce-sky130hd-retro-raytracing/", tags: "silicon art raytracing retro bryce",
        description: "Taking SKY130HD full-adder geometry from GDSII to Bryce for a ’90s render." },
    
      
      { title: "Music / DJ Set", section: "Posts",
        url: "/blog/2024/djset-buying/", tags: "art retro goa mixing djset",
        description: "Another hour of Goa." },
    
      
      { title: "My Take on Manim Slides", section: "Posts",
        url: "/blog/2024/manim-slides/", tags: "videos science communication mathematics",
        description: "Exploring Manim Slides for interactive website embedding and dynamic presentations." },
    
      
      { title: "Ada Wavetables", section: "Posts",
        url: "/blog/2024/ada-wavetable/", tags: "videos art wavetable music synthesis",
        description: "Sampling my cat, Ada, for wavetable synthesis." },
    
      
      { title: "ROM à ranger", section: "Posts",
        url: "/blog/2024/rom-a-ranger/", tags: "videos art tapeout raytracing sorting",
        description: "Sorting pixels column by column to reveal the Teras design." },
    
      
      { title: "Replacing the Thermistor in My x0x", section: "Posts",
        url: "/blog/2023/x0x-thermistor-replacement/", tags: "x0x electronics analog diy",
        description: "A thermistor change, guided by Open Music Labs' analysis of temperature compensation in exponential converters." },
    
      
      { title: "Rodec MX180 MKIII: Spring Cleaning", section: "Posts",
        url: "/blog/2023/rodec-mx180-spring-clean/", tags: "rodec electronics dj",
        description: "Cleaning my Rodec MX180 MKIII, buying replacement faders, and a look inside." },
    
      
      { title: "Building an Acacia Eurorack Case", section: "Posts",
        url: "/blog/2021/acacia-eurorack-case/", tags: "eurorack electronics diy woodworking",
        description: "An acacia case, two Mean Well supplies, and a bus-voltage mistake I found a year later." },
    
  
    
    
    
    
      
      { title: "Binary Instruments", section: "Projects",
        url: "/projects/binary-instruments/", tags: "",
        description: "An acacia Eurorack case, power boards, front panels, and a dual pitch quantizer with digital calibration." },
    
      
      { title: "BinaryTracker", section: "Projects",
        url: "/projects/binarytracker/", tags: "",
        description: "A Schism Tracker editor with Vim-style pattern editing and semantic MIDI conversion." },
    
      
      { title: "Bitmosh", section: "Projects",
        url: "/projects/bitmosh/", tags: "",
        description: "An Android app for datamoshing video through motion reuse, frame repetition, and colour control." },
    
      
      { title: "Codez", section: "Projects",
        url: "/projects/codez/", tags: "",
        description: "Annotated code figures in Typst and CeTZ, with line, region, and character anchors." },
    
      
      { title: "Emeraude-MLIR", section: "Projects",
        url: "/projects/emeraude-mlir/", tags: "",
        description: "Multi-level arithmetic compilation from real-valued intent to synthesizable hardware." },
    
      
      { title: "gdsiistl", section: "Projects",
        url: "/projects/gdsiistl/", tags: "",
        description: "Extrude GDSII process layers into STL meshes for 3D rendering." },
    
      
      { title: "OpenROAD placement experiments", section: "Projects",
        url: "/projects/gpl/", tags: "",
        description: "Placement visualisation and image-derived blockage experiments in OpenROAD." },
    
      
      { title: "MLModelMLIRGEN", section: "Projects",
        url: "/projects/mlmodelmlirgen/", tags: "",
        description: "Export torchvision models and model suites to MLIR linalg-on-tensors." },
    
      
      { title: "OSFNTC", section: "Projects",
        url: "/projects/osfntc/", tags: "",
        description: "Numerically tailored matrix-multiplication accelerators with OpenBLAS and OpenCAPI integration." },
    
      
      { title: "POF", section: "Projects",
        url: "/projects/pof/", tags: "",
        description: "Posit arithmetic operators and FPGA multilayer-perceptron experiments." },
    
      
      { title: "Le RetrOrchestre", section: "Projects",
        url: "/projects/retrorchestre/", tags: "",
        description: "MIDI-controlled instruments built from floppy drives and scanners." },
    
      
      { title: "Silicon Landscapes", section: "Projects",
        url: "/projects/silicon-landscapes/", tags: "",
        description: "Bryce renders made from the physical layers of a SKY130 full adder." },
    
      
      { title: "SUF", section: "Projects",
        url: "/projects/suf/", tags: "",
        description: "Python orchestration for reproducible OpenROAD experiments." },
    
      
      { title: "VH2V", section: "Projects",
        url: "/projects/vh2v/", tags: "",
        description: "Convert VHDL entities into Verilog modules with GHDL and Yosys." },
    
  
  
    { title: "RSCM-Net: FPGA-Aware Co-Design of Quantized DNNs with Reconfigurable Single Constant Multipliers", description: "Barbe, Bastien and Ledoux, Louis and de Dinechin, Florent and Volkova, Anastasia", section: "Publications",
      url: "/publications/#barbe_rscm_net_2026" },
  
    { title: "Floating-Point Arithmetic Paradigms for High-Performance Computing: Software Algorithms and Hardware Designs", description: "Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux:tel-04754167" },
  
    { title: "Towards Multi-Level Arithmetic Optimizations", description: "Cochard, Pierre and Forget, Luc and de Dinechin, Florent and Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_eurollvm_2025" },
  
    { title: "Towards Optimized Arithmetic Circuits with MLIR", description: "Ledoux, Louis and Cochard, Pierre and de Dinechin, Florent", section: "Publications",
      url: "/publications/#ledoux_mlir_2025" },
  
    { title: "Design-Space Exploration of Serialized Floating-Point Division for DLP Architectures", description: "Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_dlp_2025" },
  
    { title: "The Grafted Superset Approach: Bridging Python to Silicon with Asynchronous Compilation and Beyond", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_suf_2024" },
  
    { title: "LLMMMM: Large Language Models Matrix-Matrix Multiplications Characterization on Open Silicon", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_llmmmm_2024" },
  
    { title: "An Open-Source Framework for Efficient Numerically-Tailored Computations", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_osfntc_poster_2023" },
  
    { title: "A Generator of Numerically-Tailored and High-Throughput Accelerators for Batched GEMMs", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_generator_2022" },
  
    { title: "An Open-Source Framework for Efficient Numerically-Tailored Computations", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_framework_2023" },
  
    { title: "Accelerating DL inference with (Open)CAPI and posit numbers", description: "Ledoux, Louis and Casas, Marc", section: "Publications",
      url: "/publications/#ledoux_accelerating_2019" },
  
    { title: "The Walls and the Dark Silicon Era: An Arithmetic Perspective", description: "Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_taran_dark_era_2024" },
  
    { title: "Reconfigurable Constant Multipliers: Hardware Models, Optimization Algorithm and Applications", description: "Barbe, Bastien and Ledoux, Louis and Volkova, Anastasia and de Dinechin, Florent", section: "Publications",
      url: "/publications/#barbe_rcm_2026" },
  
    { title: "Frugalité et conception de circuits pour le traitement du signal audio numérique", description: "Popoff, Maxime and Michon, Romain and Risset, Tanguy and Cochard, Pierre and Ledoux, Louis and Letz, Stéphane and Orlarey, Yann and de Dinechin, Florent", section: "Publications",
      url: "/publications/#popoff_rfim_2025" },
  
    { title: "Floating-Point Datapaths in CIRCT via HAriCo and harico-arith-to-comb Lowering", description: "Ledoux, Louis and Cochard, Pierre and de Dinechin, Florent", section: "Publications",
      url: "/publications/#ledoux_eurollvm_2026_poster" },
  
    { title: "Progressive Arithmetic Lowering from Tensor Kernels to Synthesizable Datapaths", description: "Ledoux, Louis and Cochard, Pierre and de Dinechin, Florent", section: "Publications",
      url: "/publications/#ledoux_mlir_workshop_2026" },
  
    { title: "Progressive Arithmetic Optimizations: Tensor and DSP Kernels to Synthesizable Datapaths", description: "Ledoux, Louis and Cochard, Pierre and de Dinechin, Florent", section: "Publications",
      url: "/publications/#ledoux_fdf_2026" },
  
    { title: "FloPoCo and MLIR: a multi-level compilation framework for many intents", description: "Cochard, Pierre and Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_holigrail_2025" },
  
    { title: "Arithmetic Lowering with Emeraude-MLIR: Bridging Tensor and DSP Kernels to Silicon Datapaths", description: "Ledoux, Louis and Cochard, Pierre and de Dinechin, Florent", section: "Publications",
      url: "/publications/#ledoux_aussois_2026" },
  
    { title: "HAriCo: Floating-Point MLIR to CIRCT Datapaths", description: "Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_harico_school_2026" },
  
    { title: "Multi-Level Compilation of AI Tensors and Activation Functions to Silicon", description: "Ledoux, Louis", section: "Publications",
      url: "/publications/#ledoux_pepr_2026" },
  
];
