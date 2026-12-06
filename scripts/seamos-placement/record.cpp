// Headless Nesterov iteration recorder for OpenROAD 26Q2-1994-g065077a742.
#include "graphicsNone.h"
#include "gpl/Replace.h"
#include "ord/OpenRoad.hh"
#include <tcl.h>

#include <bit>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace fs = std::filesystem;
static_assert(std::endian::native == std::endian::little);

class Recorder final : public gpl::GraphicsNone {
 public:
  explicit Recorder(fs::path directory) : directory_(std::move(directory)) {}
  std::unique_ptr<gpl::AbstractGraphics> MakeNew(utl::Logger*) const override {
    return std::make_unique<Recorder>(directory_);
  }
  bool enabled() override { return true; }
  void addIter(int iteration, double) override { iteration_ = iteration; }

 protected:
  void cellPlotImpl(bool) override {
    if (iteration_ < 0 || iteration_ == saved_) return;
    auto* block = ord::OpenRoad::openRoad()->getDb()->getChip()->getBlock();
    if (cells_.empty()) {
      std::ofstream manifest(directory_ / "instances.tsv");
      manifest.exceptions(std::ios::badbit | std::ios::failbit);
      manifest << block->getDbUnitsPerMicron() << '\n';
      for (auto* cell : block->getInsts()) {
        cells_.push_back(cell);
        manifest << cell->getMaster()->getName() << '\t' << cell->getOrient().getString()
                 << '\t' << cell->getName() << '\n';
      }
      manifest.close();
      xy_.resize(2 * cells_.size());
    }
    for (size_t i = 0; i < cells_.size(); ++i) {
      auto origin = cells_[i]->getOrigin();
      xy_[2*i] = origin.x();
      xy_[2*i + 1] = origin.y();
    }
    auto path = directory_ / ("frame-" + std::to_string(iteration_) + ".xy");
    auto partial = path.string() + ".part";
    std::ofstream frame(partial, std::ios::binary);
    frame.exceptions(std::ios::badbit | std::ios::failbit);
    frame.write(reinterpret_cast<const char*>(xy_.data()), xy_.size()*sizeof(int32_t));
    frame.close();
    fs::rename(partial, path);
    saved_ = iteration_;
  }

 private:
  fs::path directory_;
  std::vector<odb::dbInst*> cells_;
  std::vector<int32_t> xy_;
  int iteration_ = -1;
  int saved_ = -1;
};

static int recordPlacement(void*, Tcl_Interp* interp, int argc, Tcl_Obj* const argv[]) {
  if (argc != 5) {
    Tcl_WrongNumArgs(interp, 1, argv, "emptyDirectory iterations density overflow");
    return TCL_ERROR;
  }
  int iterations;
  double density, overflow;
  if (Tcl_GetIntFromObj(interp, argv[2], &iterations) != TCL_OK ||
      Tcl_GetDoubleFromObj(interp, argv[3], &density) != TCL_OK ||
      Tcl_GetDoubleFromObj(interp, argv[4], &overflow) != TCL_OK) return TCL_ERROR;
  auto* app = ord::OpenRoad::openRoad();
  auto* placer = app->getReplace();
  try {
    if (iterations < 1 || !(density > 0 && density <= 1) || !(overflow > 0 && overflow < 1))
      throw std::invalid_argument("Check the maximum iteration count, density and overflow.");
    if (!app->getDb()->getChip() || !app->getDb()->getChip()->getBlock())
      throw std::invalid_argument("Load a floorplanned design first.");
    fs::path directory(Tcl_GetString(argv[1]));
    fs::create_directories(directory);
    if (!fs::is_empty(directory)) throw std::invalid_argument("Choose an empty capture directory.");
    gpl::PlaceOptions options;
    options.nesterovPlaceMaxIter = iterations;
    options.density = density;
    options.overflow = overflow;
    options.forceCenterInitialPlace = true;
    // Keep the cell population and orientations fixed across the recording.
    options.timingDrivenMode = false;
    options.routabilityDrivenMode = false;
    placer->setGraphicsInterface(Recorder(directory));
    placer->setDebug(1, 1, false, false, nullptr, 0, 0, 1, false, "");
    placer->doInitialPlace(app->getThreadCount(), options);
    placer->doNesterovPlace(app->getThreadCount(), options);
    placer->reset();
    placer->setGraphicsInterface(gpl::GraphicsNone());
    return TCL_OK;
  } catch (const std::exception& error) {
    placer->reset();
    placer->setGraphicsInterface(gpl::GraphicsNone());
    Tcl_SetObjResult(interp, Tcl_NewStringObj(error.what(), -1));
    return TCL_ERROR;
  }
}

extern "C" int Seamos_Init(Tcl_Interp* interp) {
  Tcl_CreateObjCommand(interp, "seamos_record_placement", recordPlacement, nullptr, nullptr);
  return TCL_OK;
}
